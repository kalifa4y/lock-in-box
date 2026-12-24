"""Backend unit and API integration tests (isolated temporary data dir)."""
from __future__ import annotations

import json
import os
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

_TMP_DIR = tempfile.TemporaryDirectory(prefix="lockinbox-test-")
os.environ["LOCKINBOX_DATA_DIR"] = _TMP_DIR.name

from fastapi.testclient import TestClient  # noqa: E402

from app import main, media, pipeline, planning, providers, store  # noqa: E402


class TestMediaAndPipeline(unittest.TestCase):
    def test_validate_youtube_url(self) -> None:
        self.assertEqual(
            media.validate_youtube_url("https://www.youtube.com/watch?v=abc123"),
            "https://www.youtube.com/watch?v=abc123",
        )
        self.assertEqual(
            media.validate_youtube_url("https://youtu.be/abc123"),
            "https://youtu.be/abc123",
        )
        for bad in (
            "file:///etc/passwd",
            "javascript:alert(1)",
            "https://evil.example/watch?v=1",
            "http://127.0.0.1:8765/api/health",
            "",
        ):
            with self.assertRaises(media.MediaError):
                media.validate_youtube_url(bad)

    def test_parse_vtt_formats_and_notes(self) -> None:
        sample = """WEBVTT

NOTE comment block

00:05.000 --> 00:10.000
Bonjour le monde

1:02:03.500 --> 1:02:06.000
<c>Deuxième</c> ligne
Bonjour le monde

01:02:06.000 --> 01:02:09.000
Troisième ligne
"""
        segs = media.parse_vtt(sample)
        self.assertEqual(len(segs), 3)
        self.assertAlmostEqual(segs[0]["start"], 5.0)
        self.assertEqual(segs[0]["text"], "Bonjour le monde")
        self.assertAlmostEqual(segs[1]["start"], 3723.5)
        self.assertEqual(segs[1]["text"], "Deuxième ligne")
        self.assertEqual(segs[2]["text"], "Troisième ligne")

    def test_adaptive_mode_uses_total_duration_and_checkpoints(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            audio = work / "audio.webm"
            audio.write_bytes(b"fake")
            ckpt = work / "ckpt.json"
            caps = [{"start": float(t), "end": float(t + 20), "text": "bonjour cours"} for t in range(0, 5200, 25)]
            called_langs: list[str | None] = []

            def fake_slice(_src, _s, _e, dest):
                dest.write_bytes(b"wav")
                return dest

            def fake_transcribe(_wav, language=None):
                called_langs.append(language)
                return [{"start": 0.0, "end": 5.0, "text": "bonjour cours"}]

            with mock.patch.object(media, "_crisper_setup", return_value=None), \
                 mock.patch.object(media, "slice_audio", side_effect=fake_slice), \
                 mock.patch.object(media, "transcribe_slice", side_effect=fake_transcribe):
                # 87 min part inside a 12 h video -> must pick adaptive mode!
                segs, report = media.adaptive_transcript(
                    audio,
                    0.0,
                    5234.0,
                    caps,
                    work,
                    total_duration=43113.0,
                    language="fr-orig",
                    checkpoint_path=ckpt,
                )
            self.assertEqual(report["mode"], "adaptive")
            self.assertGreater(len(segs), 0)
            self.assertTrue(all(lang == "fr" for lang in called_langs))
            self.assertFalse(ckpt.exists())

            # Without captions -> must switch to full mode.
            with mock.patch.object(media, "_crisper_setup", return_value=None), \
                 mock.patch.object(media, "slice_audio", side_effect=fake_slice), \
                 mock.patch.object(media, "transcribe_slice", side_effect=fake_transcribe):
                _, report_full = media.adaptive_transcript(
                    audio,
                    0.0,
                    1200.0,
                    [],
                    work,
                    total_duration=43113.0,
                    language="en",
                )
            self.assertEqual(report_full["mode"], "full")

    def test_adaptive_resume_skips_checkpointed_range_and_cancel(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            audio = work / "audio.webm"
            audio.write_bytes(b"fake")
            ckpt = work / "ckpt.json"
            ckpt.write_text(json.dumps({
                "mode": "full",
                "part_start": 0.0,
                "part_end": 1200.0,
                "done_ranges": ["0.00-600.00"],
                "whisper_segs": [{"start": 10.0, "end": 15.0, "text": "deja fait"}],
            }), encoding="utf-8")
            calls = 0

            def fake_slice(_src, _s, _e, dest):
                dest.write_bytes(b"wav")
                return dest

            def fake_transcribe(_wav, language=None):
                nonlocal calls
                calls += 1
                return [{"start": 0.0, "end": 5.0, "text": "seconde plage"}]

            with mock.patch.object(media, "_crisper_setup", return_value=None), \
                 mock.patch.object(media, "slice_audio", side_effect=fake_slice), \
                 mock.patch.object(media, "transcribe_slice", side_effect=fake_transcribe):
                segs, _ = media.adaptive_transcript(audio, 0.0, 1200.0, [], work, checkpoint_path=ckpt)
            self.assertEqual(calls, 1)
            self.assertTrue(any("deja fait" in s["text"] for s in segs))

            ev = threading.Event()
            ev.set()
            with mock.patch.object(media, "_crisper_setup", return_value=None):
                with self.assertRaises(media.CancelledError):
                    media.adaptive_transcript(audio, 0.0, 600.0, [], work, cancel_event=ev)

    def test_chunks_overlap_and_slice_items(self) -> None:
        segs = [{"text": "mot " * 60, "ref": f"0:{i:02d}", "start": float(i)} for i in range(10)]
        chunks = pipeline._chunks(segs, max_chars=700, overlap_chars=260)
        self.assertGreater(len(chunks), 1)
        # Trailing segment of chunk 0 should overlap start of chunk 1.
        self.assertEqual(chunks[0][1][-1]["ref"], chunks[1][1][0]["ref"])

        frames = [{"name": f"f{i}"} for i in range(4)]
        self.assertEqual(pipeline._slice_items(frames, 0, 2), frames[:2])
        self.assertEqual(pipeline._slice_items(frames, 1, 2), frames[2:])


class TestProvidersAndPlanning(unittest.TestCase):
    def setUp(self) -> None:
        store.init_db()
        with store.connect() as conn:
            conn.execute("DELETE FROM settings")

    def test_save_config_blocks_env_override_and_allows_omniroute_vision(self) -> None:
        cfg = providers.default_config()
        cfg["endpoints"][-1]["api_key_env"] = "PATH"
        cfg["endpoints"][-1]["api_key"] = "secret-test-key"
        cfg["roles"]["vision"] = "omniroute-vision"
        masked = providers.save_config(cfg)
        self.assertEqual(masked["roles"]["vision"], "omniroute-vision")
        byok = next(e for e in masked["endpoints"] if e["id"] == "byok")
        self.assertEqual(byok["api_key"], "")
        self.assertEqual(byok["api_key_env"], "")
        # Reloading must NOT overwrite omniroute-vision.
        reloaded = providers.get_config()
        self.assertEqual(reloaded["roles"]["vision"], "omniroute-vision")

    def test_save_config_rejects_bad_scheme(self) -> None:
        cfg = providers.default_config()
        cfg["endpoints"][-1]["base_url"] = "file:///etc/passwd"
        with self.assertRaises(providers.ProviderError):
            providers.save_config(cfg)

    def test_planning_deterministic_order(self) -> None:
        lessons = [
            {"id": "l2", "part_idx": 1, "idx": 2, "minutes": 30, "created_at": "t1"},
            {"id": "l1r2", "part_idx": 1, "idx": 1.02, "minutes": 15, "created_at": "t3"},
            {"id": "l1", "part_idx": 1, "idx": 1, "minutes": 30, "created_at": "t0"},
            {"id": "l1r1", "part_idx": 1, "idx": 1.01, "minutes": 15, "created_at": "t2"},
        ]
        plan = planning.compute_plan(lessons, target_days=None, daily_minutes=45)
        self.assertEqual(plan["days"]["l1"], 1)
        self.assertEqual(plan["days"]["l1r1"], 1)
        self.assertEqual(plan["days"]["l1r2"], 2)
        self.assertEqual(plan["days"]["l2"], 2)


class TestApiSecurityAndRoutes(unittest.TestCase):
    def setUp(self) -> None:
        store.init_db()
        with store.connect() as conn:
            conn.execute("DELETE FROM courses")
            conn.execute("DELETE FROM settings")
            conn.execute("DELETE FROM job_logs")
        self.client = TestClient(main.app)

    def _seed_course_and_lesson(self) -> tuple[str, str]:
        cid = store.new_id()
        pid = store.new_id()
        lid = store.new_id()
        now = store.now_iso()
        with store.connect() as conn:
            conn.execute(
                "INSERT INTO courses(id,kind,title,source_url,language,status,created_at) VALUES(?,?,?,?,?,?,?)",
                (cid, "youtube", "Cours Test", "https://www.youtube.com/watch?v=abc123", "fr", "ready", now),
            )
            conn.execute(
                "INSERT INTO parts(id,course_id,idx,title,start_sec,end_sec,status) VALUES(?,?,?,?,?,?,?)",
                (pid, cid, 1, "Intro", 0, 600, "ready"),
            )
            conn.execute(
                "INSERT INTO lessons(id,course_id,part_id,idx,kind,title,objective,content,steps_json,quiz_json,glossary_json,frames_json,clips_json,context_text,source_refs_json,minutes,created_at) "
                "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (lid, cid, pid, 1, "lesson", "Leçon 1", "Obj", "Contenu", "[]", "[]", "[]", "[]", "[]", "ctx", "[]", 20, now),
            )
        return cid, lid

    def test_security_headers_and_origin_guard(self) -> None:
        res = self.client.get("/api/health")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.headers.get("x-content-type-options"), "nosniff")
        self.assertEqual(res.headers.get("x-frame-options"), "DENY")
        csp = res.headers.get("content-security-policy", "")
        self.assertIn("default-src 'self'", csp)
        self.assertNotIn("unsafe-eval", csp)

        blocked = self.client.post(
            "/api/preview/youtube",
            json={"url": "https://www.youtube.com/watch?v=abc"},
            headers={"Origin": "https://evil.example"},
        )
        self.assertEqual(blocked.status_code, 403)

    def test_input_validation_guards(self) -> None:
        r_yt = self.client.post("/api/preview/youtube", json={"url": "file:///etc/passwd"})
        self.assertEqual(r_yt.status_code, 400)

        r_pdf_bad = self.client.post(
            "/api/courses/pdf",
            files={"file": ("fake.pdf", b"not a real pdf", "application/pdf")},
        )
        self.assertEqual(r_pdf_bad.status_code, 400)

        r_pdf_empty = self.client.post(
            "/api/courses/pdf",
            files={"file": ("empty.pdf", b"", "application/pdf")},
        )
        self.assertEqual(r_pdf_empty.status_code, 400)

        r_whisper = self.client.post("/api/models/whisper/download", json={"model": "../../evil"})
        self.assertEqual(r_whisper.status_code, 422)

    def test_get_plan_and_today_do_not_write_plan_days(self) -> None:
        cid, _ = self._seed_course_and_lesson()
        r_today = self.client.get(f"/api/courses/{cid}/today")
        r_plan = self.client.get(f"/api/courses/{cid}/plan")
        self.assertEqual(r_today.status_code, 200)
        self.assertEqual(r_plan.status_code, 200)
        with store.connect() as conn:
            count = conn.execute("SELECT COUNT(*) FROM plan_days").fetchone()[0]
        self.assertEqual(count, 0)

    def test_remediate_uses_course_kind_tutor_role_and_unique_idx(self) -> None:
        cid, lid = self._seed_course_and_lesson()
        seen: list[tuple[str, str, str]] = []

        def fake_generate(source_text, language, source_kind, role="structuring", chapter_title=""):
            seen.append((language, source_kind, role))
            return [{
                "title": "Mini-leçon",
                "objective": "Obj",
                "content": "Texte simple",
                "steps": [],
                "quiz": [],
                "glossary": [],
                "source_refs": ["0:10"],
            }]

        with mock.patch.object(pipeline, "generate_lessons", side_effect=fake_generate):
            r1 = self.client.post(f"/api/lessons/{lid}/remediate")
            r2 = self.client.post(f"/api/lessons/{lid}/remediate")
        self.assertEqual(r1.status_code, 200)
        self.assertEqual(r2.status_code, 200)
        self.assertEqual(seen, [("fr", "youtube", "tutor"), ("fr", "youtube", "tutor")])
        self.assertNotEqual(r1.json()["idx"], r2.json()["idx"])
        self.assertAlmostEqual(r1.json()["idx"], 1.01)
        self.assertAlmostEqual(r2.json()["idx"], 1.02)

    def test_chat_forwards_history_and_cancel_endpoint(self) -> None:
        cid, lid = self._seed_course_and_lesson()
        captured = {}

        def fake_chat(role, messages, max_tokens=2000, temperature=0.3):
            captured["role"] = role
            captured["messages"] = messages
            return "Réponse courte."

        with mock.patch.object(providers, "chat_role", side_effect=fake_chat):
            res = self.client.post(
                f"/api/lessons/{lid}/chat",
                json={
                    "message": "Et ensuite ?",
                    "history": [
                        {"role": "user", "text": "C'est quoi un Blueprint ?"},
                        {"role": "tutor", "text": "Un script visuel."},
                    ],
                },
            )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(captured["role"], "tutor")
        self.assertEqual(len(captured["messages"]), 4)
        self.assertEqual(captured["messages"][1]["role"], "user")
        self.assertEqual(captured["messages"][2]["role"], "assistant")

        r_cancel = self.client.post(f"/api/courses/{cid}/cancel")
        self.assertEqual(r_cancel.status_code, 200)
        self.assertTrue(r_cancel.json()["ok"])


if __name__ == "__main__":
    unittest.main()
