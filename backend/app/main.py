"""Lock-in Box API — local-first web app.

Run:  py -3.14 -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8765
"""
from __future__ import annotations

import importlib.util
import json
import math
import os
import shutil
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Literal

import httpx
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import media, pipeline, providers, store
from .planning import read_course_plan, replan_course

ALLOWED_ORIGINS = {
    "http://127.0.0.1:8765",
    "http://localhost:8765",
    "http://127.0.0.1:5173",
    "http://localhost:5173",
}
MUTATING_METHODS = {"POST", "PUT", "PATCH", "DELETE"}
MAX_PDF_BYTES = int(os.environ.get("LOCKINBOX_MAX_PDF_MB", "100")) * 1024 * 1024
CSP_HEADER = (
    "default-src 'self'; "
    "img-src 'self' data:; "
    "media-src 'self'; "
    "script-src 'self'; "
    "style-src 'self' 'unsafe-inline'; "
    "font-src 'self' data:; "
    "connect-src 'self'; "
    "object-src 'none'; "
    "base-uri 'self'; "
    "frame-ancestors 'none'"
)

app = FastAPI(title="Lock-in Box", version="0.1.0")
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost", "testserver"])
app.add_middleware(
    CORSMiddleware,
    allow_origins=sorted(ALLOWED_ORIGINS),
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type"],
)


@app.middleware("http")
async def security_middleware(request: Request, call_next):
    if request.method in MUTATING_METHODS:
        origin = request.headers.get("origin")
        sec_fetch_site = request.headers.get("sec-fetch-site")
        if origin and origin not in ALLOWED_ORIGINS:
            return JSONResponse({"detail": "Origine refusée."}, status_code=403)
        if not origin and sec_fetch_site == "cross-site":
            return JSONResponse({"detail": "Requête cross-site refusée."}, status_code=403)
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "same-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    response.headers["Cross-Origin-Opener-Policy"] = "same-origin"
    response.headers["Content-Security-Policy"] = CSP_HEADER
    return response


PROJECT_ROOT = Path(__file__).resolve().parents[2]
FRONTEND_DIST = PROJECT_ROOT / "frontend" / "dist"

_whisper_lock = threading.Lock()
_whisper_download_state: dict = {"state": "idle", "model": None, "message": None}


# Initialize at import time (idempotent) so the app works under uvicorn,
# TestClient, and any embedding without relying on startup events.
store.init_db()
store.reset_stale_processing()
providers.get_config()


# ---------------------------------------------------------------- helpers

def _course_row(course_id: str) -> dict:
    with store.connect() as conn:
        row = conn.execute("SELECT * FROM courses WHERE id=?", (course_id,)).fetchone()
    if row is None:
        raise HTTPException(404, "Cours introuvable.")
    return dict(row)


def _lesson_row(lesson_id: str) -> dict:
    with store.connect() as conn:
        row = conn.execute("SELECT * FROM lessons WHERE id=?", (lesson_id,)).fetchone()
    if row is None:
        raise HTTPException(404, "Leçon introuvable.")
    return dict(row)


def _parse_json(value, default):
    try:
        return json.loads(value) if value else default
    except (TypeError, ValueError):
        return default


def parse_lessons(rows: list[dict]) -> list[dict]:
    if not rows:
        return []
    ids = [r["id"] for r in rows]
    placeholders = ",".join("?" for _ in ids)
    with store.connect() as conn:
        prog_rows = conn.execute(
            f"SELECT lesson_id, step_index, done FROM progress WHERE lesson_id IN ({placeholders})",
            ids,
        ).fetchall()
        state_rows = conn.execute(
            f"SELECT * FROM lesson_states WHERE lesson_id IN ({placeholders})",
            ids,
        ).fetchall()
        plan_rows = conn.execute(
            f"SELECT lesson_id, day_number FROM plan_days WHERE lesson_id IN ({placeholders})",
            ids,
        ).fetchall()
    done_map: dict[str, list[int]] = {}
    for pr in prog_rows:
        if pr["done"]:
            done_map.setdefault(pr["lesson_id"], []).append(int(pr["step_index"]))
    state_map = {sr["lesson_id"]: sr for sr in state_rows}
    plan_map = {pl["lesson_id"]: int(pl["day_number"]) for pl in plan_rows}
    parsed: list[dict] = []
    for row in rows:
        out = dict(row)
        for field, default in (("steps_json", []), ("quiz_json", []), ("glossary_json", []),
                               ("frames_json", []), ("clips_json", []), ("source_refs_json", [])):
            out[field[:-5]] = _parse_json(row.get(field), default)
            out.pop(field, None)
        state = state_map.get(row["id"])
        out["done_steps"] = sorted(done_map.get(row["id"], []))
        out["completed_at"] = state["completed_at"] if state else None
        out["quiz_attempts"] = int(state["quiz_attempts"]) if state else 0
        out["best_score"] = int(state["best_score"]) if state else 0
        out["day_number"] = plan_map.get(row["id"])
        out.pop("context_text", None)
        parsed.append(out)
    return parsed


def parse_lesson(row: dict) -> dict:
    return parse_lessons([row])[0]


def _course_summaries(rows: list[dict]) -> list[dict]:
    if not rows:
        return []
    ids = [r["id"] for r in rows]
    placeholders = ",".join("?" for _ in ids)
    with store.connect() as conn:
        lesson_stats = {
            r["course_id"]: (int(r["total"]), int(r["done"]))
            for r in conn.execute(
                f"SELECT l.course_id, COUNT(*) AS total, "
                f"SUM(CASE WHEN ls.completed_at IS NOT NULL THEN 1 ELSE 0 END) AS done "
                f"FROM lessons l LEFT JOIN lesson_states ls ON ls.lesson_id = l.id "
                f"WHERE l.course_id IN ({placeholders}) GROUP BY l.course_id",
                ids,
            ).fetchall()
        }
        part_stats = {
            r["course_id"]: (int(r["total"]), int(r["ready"]))
            for r in conn.execute(
                f"SELECT course_id, COUNT(*) AS total, "
                f"SUM(CASE WHEN status='ready' THEN 1 ELSE 0 END) AS ready "
                f"FROM parts WHERE course_id IN ({placeholders}) GROUP BY course_id",
                ids,
            ).fetchall()
        }
    out = []
    for row in rows:
        lt, ld = lesson_stats.get(row["id"], (0, 0))
        pt, pr = part_stats.get(row["id"], (0, 0))
        out.append({**row, "lessons_total": lt, "lessons_done": ld,
                    "parts_total": pt, "parts_ready": pr})
    return out


def _course_summary(row: dict) -> dict:
    return _course_summaries([row])[0]


def _next_remediation_idx(conn, course_id: str, parent_idx: float) -> float:
    base = math.floor(float(parent_idx))
    row = conn.execute(
        "SELECT MAX(idx) AS mx FROM lessons WHERE course_id=? AND idx >= ? AND idx < ?",
        (course_id, float(base), float(base + 1)),
    ).fetchone()
    current = float(row["mx"]) if row and row["mx"] is not None else float(base)
    nxt = round(current + 0.01, 2)
    return nxt if nxt < base + 1 else round(current + 0.001, 3)


# ---------------------------------------------------------------- requests

class YouTubeCreate(BaseModel):
    url: str = Field(min_length=1, max_length=2048)
    target_days: int | None = Field(default=None, ge=1, le=365)
    daily_minutes: int | None = Field(default=None, ge=10, le=480)
    language: Literal["fr", "en", "es", "de"] = "fr"
    auto_process: bool = False


class PlanUpdate(BaseModel):
    target_days: int | None = Field(default=None, ge=1, le=365)
    daily_minutes: int | None = Field(default=None, ge=10, le=480)


class StepUpdate(BaseModel):
    done: bool = True


class QuizAttempt(BaseModel):
    score_percent: int = Field(ge=0, le=100)


class ChatTurn(BaseModel):
    role: Literal["user", "tutor"]
    text: str = Field(min_length=1, max_length=4000)


class ChatMessage(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
    history: list[ChatTurn] = Field(default_factory=list, max_length=20)


class Simplify(BaseModel):
    mode: Literal["simple", "detailed", "example"] = "simple"


class RemediationText(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    content: str = Field(min_length=1, max_length=40000)


class PomodoroIn(BaseModel):
    course_id: str | None = Field(default=None, max_length=64)
    lesson_id: str | None = Field(default=None, max_length=64)
    minutes: int = Field(ge=1, le=480)
    completed: bool = True


class EndpointIn(BaseModel):
    id: str = Field(min_length=1, max_length=64)
    name: str = Field(default="Endpoint", max_length=80)
    base_url: str = Field(default="", max_length=512)
    api_key: str = Field(default="", max_length=512)
    model: str = Field(default="", max_length=160)


class RolesIn(BaseModel):
    structuring: str = Field(default="failover", max_length=64)
    synthesis: str = Field(default="failover", max_length=64)
    tutor: str = Field(default="failover", max_length=64)
    vision: str = Field(default="freellmapi", max_length=64)


class ProviderConfigIn(BaseModel):
    endpoints: list[EndpointIn] = Field(min_length=1, max_length=20)
    roles: RolesIn


class ProviderTest(BaseModel):
    endpoint_id: str = Field(min_length=1, max_length=64)


class WhisperDownload(BaseModel):
    model: Literal["large-v3-turbo", "medium", "small"] = "large-v3-turbo"


class PreviewIn(BaseModel):
    url: str = Field(min_length=1, max_length=2048)


# ---------------------------------------------------------------- courses

@app.get("/api/health")
def health():
    return {"ok": True, "app": "lock-in-box", "version": "0.1.0"}


@app.post("/api/preview/youtube")
def preview_youtube(body: PreviewIn):
    try:
        info = media.video_info(body.url)
    except media.MediaError as exc:
        raise HTTPException(400, str(exc)) from exc
    parts = media.group_chapters(info)
    choice = media.choose_caption_track(info)
    return {
        "title": info.get("title"),
        "uploader": info.get("uploader"),
        "duration": info.get("duration"),
        "chapters": info.get("chapters") or [],
        "parts": parts,
        "captions": {"language": choice[0], "automatic": choice[1]} if choice else None,
    }


@app.get("/api/courses")
def list_courses():
    with store.connect() as conn:
        rows = [dict(r) for r in conn.execute("SELECT * FROM courses ORDER BY created_at DESC").fetchall()]
    return _course_summaries(rows)


@app.post("/api/courses/youtube")
def create_youtube(body: YouTubeCreate):
    try:
        course = pipeline.create_youtube_course(body.url, body.target_days, body.language)
    except media.MediaError as exc:
        raise HTTPException(400, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(400, f"Vidéo illisible : {exc}") from exc
    if body.daily_minutes:
        with store.connect() as conn:
            conn.execute("UPDATE courses SET daily_minutes=? WHERE id=?", (body.daily_minutes, course["id"]))
    if body.auto_process:
        pipeline.start_processing(course["id"])
    return _course_summary(_course_row(course["id"]))


@app.post("/api/courses/pdf")
async def create_pdf(
    file: UploadFile = File(...),
    target_days: int | None = Form(None),
    language: str = Form("fr"),
):
    if target_days is not None and not (1 <= target_days <= 365):
        raise HTTPException(400, "L’objectif doit être compris entre 1 et 365 jours.")
    if language not in ("fr", "en", "es", "de"):
        raise HTTPException(400, "Langue non prise en charge.")
    if not (file.filename or "").lower().endswith(".pdf"):
        raise HTTPException(400, "Seuls les fichiers PDF sont acceptés en V1.")
    upload_dir = store.data_dir() / "uploads"
    upload_dir.mkdir(parents=True, exist_ok=True)
    saved = upload_dir / f"{store.new_id()}.pdf"
    total = 0
    header = b""
    try:
        with saved.open("wb") as out:
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                if not header:
                    header = chunk[:5]
                total += len(chunk)
                if total > MAX_PDF_BYTES:
                    raise HTTPException(413, f"PDF trop volumineux (max {MAX_PDF_BYTES // (1024 * 1024)} Mo).")
                out.write(chunk)
        if total == 0 or not header.startswith(b"%PDF-"):
            raise HTTPException(400, "Le fichier envoyé n’est pas un PDF valide.")
        course = pipeline.create_pdf_course(saved, file.filename or "document.pdf", target_days, language)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(400, f"PDF illisible : {exc}") from exc
    finally:
        saved.unlink(missing_ok=True)
    return _course_summary(_course_row(course["id"]))


@app.get("/api/courses/{course_id}")
def get_course(course_id: str):
    course = _course_summary(_course_row(course_id))
    with store.connect() as conn:
        parts = [dict(r) for r in conn.execute(
            "SELECT * FROM parts WHERE course_id=? ORDER BY idx", (course_id,)).fetchall()]
        lessons = [dict(r) for r in conn.execute(
            "SELECT l.*, p.idx AS part_idx FROM lessons l LEFT JOIN parts p ON p.id=l.part_id "
            "WHERE l.course_id=? ORDER BY COALESCE(p.idx, 0), l.idx, l.created_at, l.id", (course_id,)).fetchall()]
        plan_rows = conn.execute(
            "SELECT pd.lesson_id, pd.day_number FROM plan_days pd JOIN lessons l ON l.id=pd.lesson_id "
            "WHERE l.course_id=?", (course_id,)).fetchall()
    parsed = parse_lessons(lessons)
    return {
        **course,
        "parts": parts,
        "lessons": parsed,
        "plan_days": {r["lesson_id"]: int(r["day_number"]) for r in plan_rows},
        "logs": store.get_logs(course_id),
    }


@app.delete("/api/courses/{course_id}")
def delete_course(course_id: str):
    _course_row(course_id)
    pipeline.cancel_processing(course_id)
    with store.connect() as conn:
        conn.execute("DELETE FROM courses WHERE id=?", (course_id,))
    cdir = store.data_dir() / "courses" / course_id
    if cdir.exists():
        shutil.rmtree(cdir, ignore_errors=True)
    return {"ok": True}


@app.post("/api/courses/{course_id}/process")
def process_course(course_id: str):
    course = _course_row(course_id)
    restarted = False
    if course["status"] == "processing":
        if pipeline.is_active(course_id):
            raise HTTPException(409, "Traitement déjà en cours.")
        store.reset_stale_processing(course_id)
        restarted = True
    if not pipeline.start_processing(course_id):
        raise HTTPException(409, "Traitement déjà en cours.")
    return {"ok": True, "restarted": restarted}


@app.post("/api/courses/{course_id}/cancel")
def cancel_course(course_id: str):
    _course_row(course_id)
    cancelled = pipeline.cancel_processing(course_id)
    if not cancelled:
        store.reset_stale_processing(course_id)
    return {"ok": True, "cancelled": cancelled}


@app.get("/api/courses/{course_id}/assets/{name}")
def course_asset(course_id: str, name: str):
    _course_row(course_id)
    safe = Path(name).name
    if not safe or safe != name or safe in (".", ".."):
        raise HTTPException(400, "Nom de fichier invalide.")
    base = (store.data_dir() / "courses" / course_id).resolve()
    for folder in (base / "assets" / "frames", base / "assets" / "clips", base / "assets"):
        candidate = (folder / safe).resolve()
        if candidate.is_relative_to(base) and candidate.is_file():
            return FileResponse(candidate)
    raise HTTPException(404, "Asset introuvable.")


# ---------------------------------------------------------------- planning

@app.put("/api/courses/{course_id}/plan")
def update_plan(course_id: str, body: PlanUpdate):
    _course_row(course_id)
    with store.connect() as conn:
        conn.execute(
            "UPDATE courses SET target_days=?, daily_minutes=? WHERE id=?",
            (body.target_days, body.daily_minutes, course_id),
        )
        conn.commit()
    plan = replan_course(course_id)
    return _plan_payload(course_id, plan)


def _plan_payload(course_id: str, plan: dict) -> dict:
    with store.connect() as conn:
        rows = conn.execute(
            "SELECT pd.day_number, l.id, l.title FROM plan_days pd JOIN lessons l ON l.id=pd.lesson_id "
            "WHERE l.course_id=? ORDER BY pd.day_number, l.idx", (course_id,)).fetchall()
    days: dict[int, list[dict]] = {}
    for r in rows:
        days.setdefault(int(r["day_number"]), []).append({"id": r["id"], "title": r["title"]})
    return {**plan, "days_detail": days}


@app.get("/api/courses/{course_id}/plan")
def get_plan(course_id: str):
    _course_row(course_id)
    plan = read_course_plan(course_id)
    return _plan_payload(course_id, plan)


@app.get("/api/courses/{course_id}/today")
def today(course_id: str):
    _course_row(course_id)
    plan = read_course_plan(course_id)
    with store.connect() as conn:
        rows = [dict(r) for r in conn.execute(
            "SELECT l.* FROM lessons l LEFT JOIN parts p ON p.id=l.part_id "
            "WHERE l.course_id=? ORDER BY COALESCE(p.idx, 0), l.idx, l.created_at, l.id",
            (course_id,),
        ).fetchall()]
        states = {r["lesson_id"]: dict(r) for r in conn.execute(
            "SELECT * FROM lesson_states WHERE lesson_id IN (SELECT id FROM lessons WHERE course_id=?)",
            (course_id,),
        ).fetchall()}
    parsed_all = parse_lessons(rows)
    day_map: dict[int, list[dict]] = {}
    for parsed in parsed_all:
        day = int(plan["days"].get(parsed["id"], parsed.get("day_number") or 1))
        parsed["day_number"] = day
        day_map.setdefault(day, []).append(parsed)
    current = None
    for day in sorted(day_map):
        if any(not l["completed_at"] for l in day_map[day]):
            current = day
            break
    if current is None and day_map:
        current = max(day_map)
    return {
        "day_number": current,
        "days_needed": plan["days_needed"],
        "daily_budget": plan["daily_budget"],
        "total_minutes": plan["total_minutes"],
        "lessons": day_map.get(current, []) if current else [],
        "states": states,
    }


# ---------------------------------------------------------------- lessons

@app.get("/api/lessons/{lesson_id}")
def get_lesson(lesson_id: str):
    return parse_lesson(_lesson_row(lesson_id))


@app.post("/api/lessons/{lesson_id}/steps/{step_index}")
def update_step(lesson_id: str, step_index: int, body: StepUpdate):
    _lesson_row(lesson_id)
    with store.connect() as conn:
        conn.execute(
            "INSERT INTO progress(lesson_id, step_index, done) VALUES(?,?,?) "
            "ON CONFLICT(lesson_id, step_index) DO UPDATE SET done=excluded.done",
            (lesson_id, step_index, 1 if body.done else 0),
        )
        conn.commit()
    return parse_lesson(_lesson_row(lesson_id))


@app.post("/api/lessons/{lesson_id}/complete")
def complete_lesson(lesson_id: str):
    _lesson_row(lesson_id)
    with store.connect() as conn:
        conn.execute(
            "INSERT INTO lesson_states(lesson_id, completed_at) VALUES(?,?) "
            "ON CONFLICT(lesson_id) DO UPDATE SET completed_at=excluded.completed_at",
            (lesson_id, store.now_iso()),
        )
        conn.commit()
    return parse_lesson(_lesson_row(lesson_id))


@app.post("/api/lessons/{lesson_id}/quiz")
def quiz_attempt(lesson_id: str, body: QuizAttempt):
    _lesson_row(lesson_id)
    score = max(0, min(100, int(body.score_percent)))
    with store.connect() as conn:
        state = conn.execute("SELECT * FROM lesson_states WHERE lesson_id=?", (lesson_id,)).fetchone()
        attempts = int(state["quiz_attempts"]) + 1 if state else 1
        best = max(score, int(state["best_score"]) if state else 0)
        conn.execute(
            "INSERT INTO lesson_states(lesson_id, quiz_attempts, best_score) VALUES(?,?,?) "
            "ON CONFLICT(lesson_id) DO UPDATE SET quiz_attempts=excluded.quiz_attempts, best_score=excluded.best_score",
            (lesson_id, attempts, best),
        )
        conn.commit()
    return {"attempts": attempts, "best_score": best, "needs_remediation": attempts >= 2 and score < 60}


def _lesson_context(lesson: dict) -> str:
    parts = [
        f"Leçon : {lesson.get('title')}",
        f"Objectif : {lesson.get('objective') or ''}",
        (lesson.get("content") or "")[:4000],
        f"Notes du quiz/corrigés : {lesson.get('quiz_json') or ''}"[:1500],
        "Extrait source (transcription) :",
        (lesson.get("context_text") or "")[:12000],
    ]
    return "\n".join(parts)


@app.post("/api/lessons/{lesson_id}/chat")
def lesson_chat(lesson_id: str, body: ChatMessage):
    lesson = _lesson_row(lesson_id)
    frames = _parse_json(lesson.get("frames_json"), [])
    def _fmt(sec) -> str:
        sec = int(sec or 0)
        return f"{sec // 3600}:{(sec % 3600) // 60:02d}:{sec % 60:02d}" if sec >= 3600 else f"{sec // 60}:{sec % 60:02d}"

    frame_notes = "\n".join(
        f"- À {_fmt(f.get('at_sec', 0))} : {f.get('description', '')}" for f in frames[:12]
    )
    system = (
        "Tu es le tuteur Lock-in Box de cette leçon. Tu réponds directement, en français simple et bref, "
        "en t’appuyant UNIQUEMENT sur le contexte fourni (leçon, transcription, descriptions d’images). "
        "Tu guides par questions et indices avant de donner la réponse complète. Si la réponse n’est pas "
        "dans le contexte, dis-le honnêtement et oriente vers le passage horodaté concerné. "
        "Termes techniques : garde l’anglais. Ne montre jamais ton raisonnement interne."
    )
    messages = [{"role": "system", "content": system}]
    for turn in body.history[-8:]:
        messages.append({
            "role": "assistant" if turn.role == "tutor" else "user",
            "content": turn.text,
        })
    user = f"Contexte :\n{_lesson_context(lesson)}\n\nDescriptions d’images :\n{frame_notes}\n\nQuestion de l’apprenant : {body.message}"
    messages.append({"role": "user", "content": user})
    try:
        answer = providers.chat_role("tutor", messages, max_tokens=6000, temperature=0.4)
    except providers.ProviderError as exc:
        raise HTTPException(502, str(exc)) from exc
    return {"answer": answer}


@app.post("/api/lessons/{lesson_id}/simplify")
def lesson_simplify(lesson_id: str, body: Simplify):
    lesson = _lesson_row(lesson_id)
    modes = {
        "simple": "Réécris cette leçon beaucoup plus simplement, phrases courtes, un exemple concret de plus, comme pour un débutant total. Garde les termes techniques anglais avec une courte explication entre parenthèses à la première occurrence.",
        "detailed": "Développe cette leçon avec plus de détails : définitions, pourquoi, pièges fréquents et exemples supplémentaires. Reste fidèle au contenu source.",
        "example": "Donne un NOUVEL exemple concret, différent de celui de la leçon, qui illustre exactement le même concept, étape par étape.",
    }
    instruction = modes.get(body.mode, modes["simple"])
    try:
        text = providers.chat_role("tutor", [
            {"role": "system", "content": "Tu es le tuteur Lock-in Box. Tu réponds directement, en français simple, fidèle au contexte fourni, sans exposer ton raisonnement interne."},
            {"role": "user", "content": f"{instruction}\n\nContexte :\n{_lesson_context(lesson)}"},
        ], max_tokens=6000, temperature=0.4)
    except providers.ProviderError as exc:
        raise HTTPException(502, str(exc)) from exc
    return {"text": text, "mode": body.mode}


@app.post("/api/lessons/{lesson_id}/remediate")
def lesson_remediate(lesson_id: str):
    lesson = _lesson_row(lesson_id)
    course = _course_row(lesson["course_id"])
    try:
        lessons = pipeline.generate_lessons(
            "OBJECTIF SPÉCIAL : leçon de remédiation très simple pour un apprenant qui vient d’échouer le quiz. "
            "Reprends uniquement les points essentiels ci-dessous, au pas à pas, avec un exemple guidé.\n\n" + _lesson_context(lesson),
            course["language"],
            course["kind"],
            role="tutor",
        )
    except Exception as exc:
        raise HTTPException(502, str(exc)) from exc
    if not lessons:
        raise HTTPException(502, "Le modèle n’a produit aucune remédiation.")
    item = lessons[0]
    with store.connect() as conn:
        idx = _next_remediation_idx(conn, lesson["course_id"], lesson["idx"])
        new_id = store.new_id()
        conn.execute(
            "INSERT INTO lessons(id,course_id,part_id,idx,kind,title,objective,content,steps_json,quiz_json,"
            "glossary_json,frames_json,clips_json,context_text,source_refs_json,minutes,created_at) "
            "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (new_id, lesson["course_id"], lesson["part_id"], idx, "remediation", item["title"],
             item["objective"], item["content"], json.dumps(item["steps"], ensure_ascii=False),
             json.dumps(item["quiz"], ensure_ascii=False), json.dumps(item["glossary"], ensure_ascii=False),
             lesson.get("frames_json") or "[]", lesson.get("clips_json") or "[]",
             _lesson_context(lesson), json.dumps(item["source_refs"], ensure_ascii=False),
             15, store.now_iso()),
        )
    replan_course(lesson["course_id"])
    return parse_lesson(_lesson_row(new_id))


@app.post("/api/lessons/{lesson_id}/remediate-text")
def lesson_remediate_text(lesson_id: str, body: RemediationText):
    lesson = _lesson_row(lesson_id)
    with store.connect() as conn:
        idx = _next_remediation_idx(conn, lesson["course_id"], lesson["idx"])
        new_id = store.new_id()
        conn.execute(
            "INSERT INTO lessons(id,course_id,part_id,idx,kind,title,objective,content,steps_json,quiz_json,"
            "glossary_json,frames_json,clips_json,context_text,source_refs_json,minutes,created_at) "
            "VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (new_id, lesson["course_id"], lesson["part_id"], idx, "remediation", body.title[:200],
             "Version adaptée générée à la demande", body.content, "[]", "[]", "[]",
             lesson.get("frames_json") or "[]", lesson.get("clips_json") or "[]",
             _lesson_context(lesson), "[]", 15, store.now_iso()),
        )
    replan_course(lesson["course_id"])
    return parse_lesson(_lesson_row(new_id))


# ---------------------------------------------------------------- pomodoro

@app.post("/api/pomodoros")
def record_pomodoro(body: PomodoroIn):
    with store.connect() as conn:
        pid = store.new_id()
        conn.execute(
            "INSERT INTO pomodoros(id,course_id,lesson_id,minutes,completed,created_at) VALUES(?,?,?,?,?,?)",
            (pid, body.course_id, body.lesson_id, max(1, int(body.minutes)), 1 if body.completed else 0, store.now_iso()),
        )
        conn.commit()
    return {"ok": True, "id": pid}


@app.get("/api/pomodoros")
def list_pomodoros(course_id: str | None = None):
    with store.connect() as conn:
        if course_id:
            rows = conn.execute("SELECT * FROM pomodoros WHERE course_id=? ORDER BY created_at DESC LIMIT 200", (course_id,)).fetchall()
        else:
            rows = conn.execute("SELECT * FROM pomodoros ORDER BY created_at DESC LIMIT 200").fetchall()
    return [dict(r) for r in rows]


# ---------------------------------------------------------------- settings

@app.get("/api/settings/providers")
def get_providers():
    return providers.mask_config(providers.get_config())


@app.put("/api/settings/providers")
def put_providers(body: ProviderConfigIn):
    try:
        return providers.save_config(body.model_dump())
    except providers.ProviderError as exc:
        raise HTTPException(400, str(exc)) from exc


@app.post("/api/settings/providers/test")
def test_provider(body: ProviderTest):
    cfg = providers.get_config()
    ep = next((e for e in cfg.get("endpoints", []) if e["id"] == body.endpoint_id), None)
    if ep is None:
        raise HTTPException(404, "Fournisseur introuvable.")
    return providers.test_endpoint(ep)


def _probe_provider(ep: dict) -> dict:
    base = (ep.get("base_url") or "").rstrip("/")
    entry = {"id": ep["id"], "ok": False, "latency_ms": 0, "models": [ep.get("model")] if ep.get("model") else []}
    if not base:
        return entry
    start = time.time()
    try:
        resp = httpx.get(base + "/models", headers=providers._headers(ep), timeout=4)
        entry["latency_ms"] = int((time.time() - start) * 1000)
        if resp.status_code < 400:
            entry["ok"] = True
            ids = [m.get("id", "") for m in resp.json().get("data", []) if isinstance(m, dict) and m.get("id")]
            curated = [i for i in ids if i.startswith("auto") or i in ("fusion",)]
            if ep.get("model") and ep["model"] not in curated:
                curated.insert(0, ep["model"])
            entry["models"] = curated[:25] or ids[:10]
        else:
            entry["message"] = f"HTTP {resp.status_code}"
    except Exception:
        entry["latency_ms"] = int((time.time() - start) * 1000)
        entry["message"] = "injoignable"
    return entry


def _provider_statuses() -> list[dict]:
    endpoints = providers.get_config().get("endpoints", [])
    if not endpoints:
        return []
    with ThreadPoolExecutor(max_workers=min(5, len(endpoints))) as pool:
        return list(pool.map(_probe_provider, endpoints))


@app.get("/api/models/status")
def models_status():
    ws = media.whisper_status()
    with _whisper_lock:
        dl = dict(_whisper_download_state)
    return {
        "providers": _provider_statuses(),
        "transcription": {
            "ready": bool(ws["crisper"].get("available") or ws["faster_local"]),
            "tools_ok": bool(shutil.which("ffmpeg")) and importlib.util.find_spec("yt_dlp") is not None,
            "model_cached": bool(ws["crisper"].get("available") or ws["faster_local"]),
            "configured_model": os.environ.get("LOCKINBOX_WHISPER_MODEL", "large-v3-turbo"),
            "crisper": ws["crisper"],
            "faster_local": ws["faster_local"],
        },
        "whisper_download": dl,
    }


def _download_whisper(model: str) -> None:
    with _whisper_lock:
        _whisper_download_state.update({"state": "downloading", "model": model, "message": "Téléchargement du modèle audio…"})
    try:
        from faster_whisper import WhisperModel

        WhisperModel(model, device="cpu", compute_type="int8")
        with _whisper_lock:
            _whisper_download_state.update({"state": "ready", "message": "Modèle audio téléchargé et prêt."})
    except Exception as exc:
        with _whisper_lock:
            _whisper_download_state.update({"state": "failed", "message": f"Échec du téléchargement : {exc}"})


@app.post("/api/models/whisper/download")
def whisper_download(body: WhisperDownload):
    with _whisper_lock:
        if _whisper_download_state.get("state") == "downloading":
            raise HTTPException(409, "Un téléchargement est déjà en cours.")
        _whisper_download_state.update({"state": "downloading", "model": body.model, "message": "Démarrage du téléchargement…"})
        snapshot = dict(_whisper_download_state)
    threading.Thread(target=_download_whisper, args=(body.model,), daemon=True).start()
    return {"ok": True, **snapshot}


@app.get("/api/models/whisper/download/status")
def whisper_download_status():
    with _whisper_lock:
        return dict(_whisper_download_state)


# ---------------------------------------------------------------- frontend

if FRONTEND_DIST.exists():
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIST), html=True), name="frontend")
else:
    @app.get("/")
    def root_missing_frontend():
        return {
            "app": "Lock-in Box (backend)",
            "message": "Frontend non compilé. Lance : cd frontend && npm install && npm run build, puis relance le serveur.",
        }
