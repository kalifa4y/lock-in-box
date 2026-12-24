"""Media pipeline: YouTube captions/audio, adaptive Whisper cross-check,
ffmpeg frames/clips, and PDF text/image extraction."""
from __future__ import annotations

import difflib
import json
import os
import re
import subprocess
import threading
import unicodedata
from pathlib import Path
from urllib.parse import urlparse

import httpx

PART_SECONDS = 90 * 60
FULL_WHISPER_MAX_SECONDS = 2 * 60 * 60
DIVERGENCE_THRESHOLD = 0.72
MAX_CAPTION_BYTES = 25 * 1024 * 1024
ALLOWED_YOUTUBE_HOSTS = {
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtu.be",
}


class MediaError(RuntimeError):
    pass


class CancelledError(RuntimeError):
    pass


def validate_youtube_url(url: str) -> str:
    """Allow only http(s) URLs targeting YouTube hosts."""
    clean = (url or "").strip()
    if not clean or len(clean) > 2048:
        raise MediaError("Lien YouTube invalide.")
    parsed = urlparse(clean)
    host = (parsed.hostname or "").lower()
    if parsed.scheme not in ("http", "https") or host not in ALLOWED_YOUTUBE_HOSTS:
        raise MediaError("Seuls les liens YouTube (youtube.com ou youtu.be) sont acceptés.")
    return clean


# ---------------------------------------------------------------- YouTube

_impersonate_cache: dict = {"probed": False, "value": None}


def _impersonate_target():
    """Browser impersonation target if this yt-dlp/curl_cffi combo supports it."""
    if _impersonate_cache["probed"]:
        return _impersonate_cache["value"]
    _impersonate_cache["probed"] = True
    candidates = []
    try:
        from yt_dlp.networking.impersonate import ImpersonateTarget

        candidates.append(ImpersonateTarget(client="chrome", os="windows"))
    except Exception:
        pass
    candidates += ["chrome", True]
    import yt_dlp

    for cand in candidates:
        try:
            yt_dlp.YoutubeDL({"quiet": True, "impersonate": cand})
            _impersonate_cache["value"] = cand
            return cand
        except Exception:
            continue
    return None


def _ydl(opts_extra: dict | None = None):
    import yt_dlp

    opts = {
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "retries": 10,
        "fragment_retries": 10,
        "js_runtimes": {"deno": {}, "node": {}},
        "http_headers": {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36",
            "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.8",
        },
    }
    target = _impersonate_target()
    if target is not None:
        opts["impersonate"] = target
    if opts_extra:
        opts.update(opts_extra)
    return yt_dlp.YoutubeDL(opts)


def video_info(url: str) -> dict:
    clean = validate_youtube_url(url)
    try:
        with _ydl() as ydl:
            return ydl.extract_info(clean, download=False, process=False)
    except Exception as exc:  # yt-dlp raises many types
        raise MediaError(f"Impossible de lire cette vidéo YouTube : {exc}") from exc


def group_chapters(info: dict) -> list[dict]:
    """Group YouTube chapters into ~90-minute parts aligned on chapter edges."""
    duration = float(info.get("duration") or 0)
    chapters = info.get("chapters") or []
    if not chapters:
        parts = []
        start = 0.0
        idx = 1
        while start < duration:
            end = min(duration, start + PART_SECONDS)
            parts.append({"idx": idx, "title": f"Partie {idx}", "start": start, "end": end})
            start, idx = end, idx + 1
        return parts
    bounds = []
    for i, ch in enumerate(chapters):
        start = float(ch.get("start_time") or 0)
        end = float(chapters[i + 1].get("start_time")) if i + 1 < len(chapters) else duration
        bounds.append({"title": ch.get("title") or f"Chapitre {i+1}", "start": start, "end": end})
    parts = []
    cur = None
    for b in bounds:
        if cur is None:
            cur = {"idx": len(parts) + 1, "title": b["title"], "start": b["start"], "end": b["end"]}
            continue
        if b["end"] - cur["start"] >= PART_SECONDS and b["start"] - cur["start"] >= 1800:
            parts.append(cur)
            cur = {"idx": len(parts) + 1, "title": b["title"], "start": b["start"], "end": b["end"]}
        else:
            cur["end"] = b["end"]
    if cur is not None:
        parts.append(cur)
    for i, p in enumerate(parts, 1):
        p["idx"] = i
        if not p["title"]:
            p["title"] = f"Partie {i}"
    return parts


def _orig_lang(auto: dict, manual: dict) -> str | None:
    for key in list(manual.keys()) + list(auto.keys()):
        if key.endswith("-orig"):
            return key[:-5]
    return None


def choose_caption_track(info: dict) -> tuple[str, bool] | None:
    """Return (language, is_automatic). Creator/manual captions win over auto."""
    manual = info.get("subtitles") or {}
    auto = info.get("automatic_captions") or {}
    orig = _orig_lang(auto, manual)
    prefs = []
    if orig:
        prefs += [orig + "-orig", orig]
    prefs += [info.get("language"), "fr", "en", "es"]
    for lang in prefs:
        if lang and lang in manual:
            return lang, False
    for lang in prefs:
        if lang and lang in auto:
            return lang, True
    if manual:
        return sorted(manual.keys())[0], False
    if auto:
        return sorted(auto.keys())[0], True
    return None


def download_captions(url: str, info: dict, dest_vtt: Path) -> dict | None:
    choice = choose_caption_track(info)
    if not choice:
        return None
    lang, is_auto = choice
    tracks = (info.get("automatic_captions") or {}).get(lang) if is_auto else (info.get("subtitles") or {}).get(lang)
    fmt = next((f for f in (tracks or []) if f.get("ext") == "vtt"), None)
    if not fmt or not fmt.get("url"):
        return {"language": lang, "automatic": is_auto, "path": None}
    with httpx.Client(timeout=60, follow_redirects=True) as client:
        with client.stream("GET", fmt["url"]) as resp:
            resp.raise_for_status()
            ctype = (resp.headers.get("content-type") or "").lower()
            if ctype and not any(t in ctype for t in ("text/vtt", "text/plain", "octet-stream")):
                raise MediaError(f"Format de sous-titres inattendu ({ctype}).")
            chunks: list[bytes] = []
            total = 0
            for chunk in resp.iter_bytes():
                total += len(chunk)
                if total > MAX_CAPTION_BYTES:
                    raise MediaError("Fichier de sous-titres trop volumineux.")
                chunks.append(chunk)
    text = b"".join(chunks).decode("utf-8", errors="replace")
    if not text.lstrip().startswith("WEBVTT"):
        raise MediaError("Contenu de sous-titres invalide.")
    dest_vtt.write_text(text, encoding="utf-8")
    return {"language": lang, "automatic": is_auto, "path": str(dest_vtt)}


def download_audio(url: str, dest_dir: Path, log_cb=None) -> Path:
    clean = validate_youtube_url(url)
    dest_dir.mkdir(parents=True, exist_ok=True)
    existing = [p for p in sorted(dest_dir.glob("audio_src.*")) if not str(p).endswith(".part")]
    if existing:
        return existing[0]

    progress = {"last": -10}

    def hook(d):
        if d.get("status") == "downloading" and log_cb:
            total = d.get("total_bytes_estimate") or d.get("total_bytes") or 0
            done = d.get("downloaded_bytes") or 0
            if total:
                pct = int(done * 100 / total)
                if pct >= progress["last"] + 10:
                    progress["last"] = pct
                    log_cb(f"Téléchargement audio : {pct}%")

    opts = {
        "format": "bestaudio/best",
        "outtmpl": str(dest_dir / "audio_src.%(ext)s"),
        "quiet": True,
        "no_warnings": True,
        "progress_hooks": [hook] if log_cb else [],
    }
    try:
        with _ydl(opts) as ydl:
            ydl.download([clean])
    except Exception as exc:
        raise MediaError(f"Téléchargement audio impossible : {exc}") from exc
    files = [p for p in sorted(dest_dir.glob("audio_src.*")) if not str(p).endswith(".part")]
    if not files:
        raise MediaError("Aucun fichier audio téléchargé.")
    return files[0]


def best_video_stream_url(url: str, info: dict | None = None) -> str | None:
    """Best <=720p video stream URL for ffmpeg grabs.

    HLS (m3u8_native) playlists are preferred: ffmpeg can seek them
    efficiently and they proved more reliable than signed https URLs,
    which intermittently return 403.
    """
    data = info if info is not None else video_info(url)
    fmts = data.get("formats") or []
    cands = [
        f for f in fmts
        if f.get("vcodec") not in (None, "none") and f.get("height") and int(f["height"]) <= 720 and f.get("url")
    ]
    if not cands:
        return None
    cands.sort(key=lambda f: (
        0 if (f.get("protocol") or "") == "m3u8_native" else 1,
        -int(f.get("height") or 0),
        0 if (f.get("ext") or "") == "mp4" else 1,
    ))
    return cands[0]["url"]


# ---------------------------------------------------------------- captions

_TS_RE = re.compile(r"(?:(\d+):)?(\d{2}):(\d{2})\.(\d{3})\s+-->\s+(?:(\d+):)?(\d{2}):(\d{2})\.(\d{3})")


def _ts_to_sec(h, m, s, ms) -> float:
    return int(h or 0) * 3600 + int(m) * 60 + int(s) + int(ms) / 1000.0


def parse_vtt(text: str) -> list[dict]:
    segments: list[dict] = []
    prev_lines: list[str] = []
    normalized = text.replace("\r\n", "\n").replace("\r", "\n")
    for block in re.split(r"\n\s*\n", normalized):
        stripped = block.strip()
        if not stripped or stripped.startswith("NOTE"):
            continue
        match = _TS_RE.search(block)
        if not match:
            continue
        start = _ts_to_sec(*match.groups()[:4])
        end = _ts_to_sec(*match.groups()[4:])
        raw_lines = []
        for line in block.splitlines():
            if "-->" in line or line.startswith(("WEBVTT", "Kind:", "Language:")):
                continue
            clean = re.sub(r"<[^>]+>", "", line).strip()
            clean = re.sub(r"\s+", " ", clean)
            if clean:
                raw_lines.append(clean)
        lines = [l for l in raw_lines if l not in prev_lines] if prev_lines else raw_lines
        text_clean = " ".join(lines).strip()
        prev_lines = raw_lines
        if text_clean:
            segments.append({"start": start, "end": end, "text": text_clean})
    return segments


def normalize_text(s: str) -> str:
    s = unicodedata.normalize("NFKD", (s or "").lower())
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9 ]+", " ", s).strip()


def text_similarity(a: str, b: str) -> float:
    na, nb = normalize_text(a), normalize_text(b)
    if not na or not nb:
        return 0.0
    return difflib.SequenceMatcher(None, na.split(), nb.split()).ratio()


# ---------------------------------------------------------------- ffmpeg

def _ffmpeg_timeout() -> float:
    try:
        return float(os.environ.get("LOCKINBOX_FFMPEG_TIMEOUT", "180"))
    except ValueError:
        return 180.0


def _run(cmd: list[str], timeout: float | None = None) -> None:
    effective = timeout if timeout is not None else _ffmpeg_timeout()
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=effective,
        )
    except subprocess.TimeoutExpired as exc:
        raise MediaError(f"ffmpeg a dépassé le délai ({int(effective)} s).") from exc
    if proc.returncode != 0:
        raise MediaError(f"ffmpeg a échoué : {(proc.stderr or '')[-500:]}")


def slice_audio(src: Path, start: float, end: float, dest: Path) -> Path:
    dest.parent.mkdir(parents=True, exist_ok=True)
    try:
        _run(["ffmpeg", "-y", "-v", "error", "-ss", str(start), "-to", str(end), "-i", str(src),
              "-vn", "-ac", "1", "-ar", "16000", str(dest)])
    except Exception:
        dest.unlink(missing_ok=True)
        raise
    return dest


def ffprobe_duration(path: Path) -> float:
    try:
        proc = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=30,
        )
        return float((proc.stdout or "0").strip())
    except (ValueError, subprocess.TimeoutExpired):
        return 0.0


def extract_frame(src: Path | str, at_sec: float, dest: Path) -> Path:
    dest.parent.mkdir(parents=True, exist_ok=True)
    try:
        _run(["ffmpeg", "-y", "-v", "error", "-ss", str(at_sec), "-i", str(src),
              "-frames:v", "1", "-vf", "scale=min(1280\\,iw):-1", "-q:v", "3", str(dest)])
    except Exception:
        dest.unlink(missing_ok=True)
        raise
    return dest


def extract_clip(src: Path | str, start: float, dur: float, dest: Path, audio_src: Path | None = None) -> Path:
    dest.parent.mkdir(parents=True, exist_ok=True)
    inputs = ["-ss", str(start), "-i", str(src)]
    maps: list[str] = []
    if audio_src is not None and Path(audio_src).exists():
        inputs += ["-ss", str(start), "-i", str(audio_src)]
        maps = ["-map", "0:v:0", "-map", "1:a:0"]
    try:
        _run(["ffmpeg", "-y", "-v", "error", *inputs, *maps, "-t", str(dur),
              "-vf", "scale=min(854\\,iw):-1", "-c:v", "libx264", "-preset", "ultrafast", "-crf", "28",
              "-c:a", "aac", str(dest)])
    except Exception:
        dest.unlink(missing_ok=True)
        raise
    return dest


CUE_WORDS = (
    "cliquez", "cliquer", "regardez", "ici", "dans le panneau", "notez", "ensuite",
    "click", "here", "notice", "now look", "in the panel", "step by step",
)


def find_cue_moments(segments: list[dict], start: float, end: float, max_clips: int = 6) -> list[float]:
    moments: list[float] = []
    for seg in segments:
        if start <= seg["start"] <= end:
            low = seg["text"].lower()
            if any(w in low for w in CUE_WORDS):
                if not moments or seg["start"] - moments[-1] > 20:
                    moments.append(float(seg["start"]))
        if len(moments) >= max_clips:
            break
    return moments


# ---------------------------------------------------------------- Whisper

_whisper_model_cache: dict = {}


def _whisper_model_name() -> str:
    return os.environ.get("LOCKINBOX_WHISPER_MODEL", "large-v3-turbo")


def _read_wav_float32(path: Path):
    """Read a wav slice as float32 mono samples (stdlib wave only).

    Avoids faster-whisper's PyAV audio loader, whose API changed in recent
    PyAV versions (metadata_errors kwarg removed).
    """
    import wave

    import numpy as np

    with wave.open(str(path), "rb") as wf:
        if wf.getsampwidth() != 2:
            raise MediaError(f"Segment audio inattendu (échantillons {wf.getsampwidth()*8} bits).")
        frames = wf.readframes(wf.getnframes())
        channels = wf.getnchannels()
    audio = np.frombuffer(frames, dtype=np.int16).astype(np.float32) / 32768.0
    if channels > 1:
        audio = audio.reshape(-1, channels).mean(axis=1)
    return audio


def _openai_whisper_transcribe(wav_path: Path, name: str, language: str | None) -> list[dict]:
    import whisper  # openai-whisper fallback engine (local weights only, never downloads)

    key = ("ow", name)
    if key not in _whisper_model_cache:
        candidates = [
            Path.home() / ".cache" / "whisper" / f"{name}.pt",
            Path.home() / ".cache" / "whisper" / "turbo.pt" if name == "large-v3-turbo" else Path(),
        ]
        local = next((c for c in candidates if str(c) and c.exists()), None)
        if local is None:
            raise MediaError("poids openai-whisper absents en local (aucun téléchargement effectué)")
        _whisper_model_cache[key] = whisper.load_model(str(local))
    result = _whisper_model_cache[key].transcribe(str(wav_path), language=language)
    return [{"start": float(s["start"]), "end": float(s["end"]), "text": s["text"].strip()}
            for s in result.get("segments", []) if s["text"].strip()]


_crisper_cache: dict = {"probed": False, "value": None}


def _crisper_setup() -> dict | None:
    """Detect the already-installed CrisperWhisper setup.

    Prefers LOCKINBOX_TEXTCUT_PYTHON; otherwise scans the local scratch venv.
    Returns None when not present. Never downloads anything.
    """
    if _crisper_cache["probed"]:
        return _crisper_cache["value"]
    _crisper_cache["probed"] = True
    result = None
    hub = Path.home() / ".cache" / "huggingface" / "hub"
    model_id = os.environ.get("LOCKINBOX_CRISPER_MODEL_ID", "nyralabs/CrisperWhisper2.0_turbo")
    org, repo = model_id.split("/", 1) if "/" in model_id else ("nyralabs", model_id)
    snapshots = sorted((hub / f"models--{org}--{repo}").glob("snapshots/*/model.safetensors")) if hub.exists() else []
    model_path = None
    for p in snapshots:
        try:
            if p.stat().st_size > 100_000_000:
                model_path = p
                break
        except OSError:
            continue
    pythons: list[Path] = []
    env_py = os.environ.get("LOCKINBOX_TEXTCUT_PYTHON")
    if env_py:
        pythons.append(Path(env_py))
    else:
        # Legacy local fallback when LOCKINBOX_TEXTCUT_PYTHON is not set.
        scratch = Path.home() / ".gemini" / "antigravity" / "scratch"
        if scratch.exists():
            pythons += sorted(scratch.glob("*/backend/.venv/Scripts/python.exe"))
    python_exe = next((p for p in pythons if p.exists()), None)
    worker = Path(__file__).resolve().parents[2] / "scripts" / "crisper_worker.py"
    if python_exe is not None and model_path is not None and worker.exists():
        result = {
            "python": str(python_exe),
            "model_id": model_id,
            "model_path": str(model_path),
            "size_gb": round(model_path.stat().st_size / 1e9, 2),
            "worker": str(worker),
        }
    _crisper_cache["value"] = result
    return result


def _faster_whisper_local(name: str) -> Path | None:
    """Local faster-whisper snapshot dir for `name`, or None (never downloads)."""
    env_path = os.environ.get("LOCKINBOX_WHISPER_MODEL_PATH")
    if env_path and Path(env_path).exists():
        return Path(env_path)
    hub = Path.home() / ".cache" / "huggingface" / "hub"
    if not hub.exists():
        return None
    for pattern in (
        f"models--Systran--faster-whisper-{name}",
        f"models--mobiuslabsgmbh--faster-whisper-{name}",
    ):
        for model_bin in sorted((hub / pattern).glob("snapshots/*/model.bin")):
            if model_bin.stat().st_size > 10_000_000:
                return model_bin.parent
    return None


def whisper_status() -> dict:
    crisper = _crisper_setup()
    faster_local = []
    hub = Path.home() / ".cache" / "huggingface" / "hub"
    if hub.exists():
        for snap in sorted(hub.glob("models--*faster-whisper*")):
            for model_bin in snap.glob("snapshots/*/model.bin"):
                if model_bin.stat().st_size > 10_000_000:
                    faster_local.append({"repo": snap.name, "size_gb": round(model_bin.stat().st_size / 1e9, 2)})
    return {
        "crisper": (
            {"available": True, "model": crisper["model_id"], "size_gb": crisper["size_gb"], "python": crisper["python"]}
            if crisper else {"available": False}
        ),
        "faster_local": faster_local,
    }


def _normalize_whisper_lang(language: str | None) -> str | None:
    if not language:
        return None
    base = language.strip().lower()
    if base.endswith("-orig"):
        base = base[:-5]
    if base == "auto" or not base:
        return None
    return base.split("-", 1)[0]


def _transcribe_crisper(wav_path: Path, language: str | None) -> list[dict]:
    setup = _crisper_setup()
    if setup is None:
        raise MediaError("installation CrisperWhisper locale introuvable")
    env = {**os.environ, "HF_HUB_OFFLINE": "1", "TRANSFORMERS_OFFLINE": "1"}
    try:
        timeout = float(os.environ.get("LOCKINBOX_WHISPER_TIMEOUT", "1800"))
    except ValueError:
        timeout = 1800.0
    lang = _normalize_whisper_lang(language) or "auto"
    proc = subprocess.run(
        [setup["python"], setup["worker"], str(wav_path), setup["model_id"], lang],
        capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout, env=env,
    )
    if proc.returncode != 0:
        raise MediaError(f"worker CrisperWhisper en échec : {(proc.stderr or '')[-400:]}")
    lines = [l for l in (proc.stdout or "").splitlines() if l.strip()]
    if not lines:
        raise MediaError("worker CrisperWhisper : aucune sortie")
    data = json.loads(lines[-1])
    return [
        {"start": float(s["start"]), "end": float(s["end"]), "text": str(s["text"]).strip()}
        for s in data if str(s.get("text", "")).strip()
    ]


class _CrisperBatchSession:
    """Keep one CrisperWhisper worker alive across multiple audio slices."""

    def __init__(self, language: str | None = None) -> None:
        self.language = _normalize_whisper_lang(language) or "auto"
        self.proc: subprocess.Popen[str] | None = None

    def __enter__(self) -> "_CrisperBatchSession | None":
        setup = _crisper_setup()
        if setup is None:
            return None
        env = {**os.environ, "HF_HUB_OFFLINE": "1", "TRANSFORMERS_OFFLINE": "1"}
        try:
            self.proc = subprocess.Popen(
                [setup["python"], setup["worker"], "--batch", setup["model_id"], self.language],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                encoding="utf-8",
                errors="replace",
                env=env,
                bufsize=1,
            )
            assert self.proc.stdout is not None
            ready_line = self.proc.stdout.readline()
            if not ready_line:
                err = (self.proc.stderr.read() if self.proc.stderr else "")[-400:]
                self.close()
                raise MediaError(f"worker batch CrisperWhisper arrêté au démarrage : {err}")
            payload = json.loads(ready_line)
            if not payload.get("ready"):
                self.close()
                raise MediaError("worker batch CrisperWhisper non prêt.")
            return self
        except Exception:
            self.close()
            raise

    def transcribe(self, wav_path: Path, language: str | None = None) -> list[dict]:
        if self.proc is None or self.proc.stdin is None or self.proc.stdout is None:
            raise MediaError("worker batch CrisperWhisper fermé")
        req = {"wav": str(wav_path), "language": _normalize_whisper_lang(language) or self.language}
        self.proc.stdin.write(json.dumps(req, ensure_ascii=False) + "\n")
        self.proc.stdin.flush()
        line = self.proc.stdout.readline()
        if not line:
            err = (self.proc.stderr.read() if self.proc.stderr else "")[-400:]
            raise MediaError(f"worker batch CrisperWhisper interrompu : {err}")
        data = json.loads(line)
        if not data.get("ok"):
            raise MediaError(f"worker batch CrisperWhisper : {data.get('error', 'erreur inconnue')}")
        words = data.get("words") or []
        return [
            {"start": float(s["start"]), "end": float(s["end"]), "text": str(s["text"]).strip()}
            for s in words if str(s.get("text", "")).strip()
        ]

    def close(self) -> None:
        proc = self.proc
        self.proc = None
        if proc is None:
            return
        try:
            if proc.stdin:
                proc.stdin.write(json.dumps({"cmd": "quit"}) + "\n")
                proc.stdin.flush()
                proc.stdin.close()
        except OSError:
            pass
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait(timeout=5)

    def __exit__(self, exc_type, exc, tb) -> None:
        self.close()


def transcribe_slice(wav_path: Path, language: str | None = None) -> list[dict]:
    """Transcribe one wav slice with already-installed local engines only.

    Order: CrisperWhisper (TextCut Studio venv, GPU, cached weights),
    then a local faster-whisper snapshot, then local openai-whisper weights.
    Nothing is ever downloaded from here.
    """
    name = _whisper_model_name()
    errors: list[str] = []
    try:
        return _transcribe_crisper(wav_path, language)
    except Exception as exc:
        errors.append(f"crisper: {exc}")
    local_fw = _faster_whisper_local(name)
    if local_fw is not None:
        try:
            from faster_whisper import WhisperModel

            key = ("fw", str(local_fw))
            if key not in _whisper_model_cache:
                try:
                    _whisper_model_cache[key] = WhisperModel(str(local_fw), device="cuda", compute_type="float16")
                except Exception:
                    _whisper_model_cache[key] = WhisperModel(str(local_fw), device="cpu", compute_type="int8")
            model = _whisper_model_cache[key]
            audio = _read_wav_float32(wav_path)
            try:
                segs, _info = model.transcribe(audio, language=language, vad_filter=False)
                segments = list(segs)
            except Exception:
                # CUDA runtime may be missing (e.g. cublas64_12.dll) — the model
                # constructor succeeds lazily, inference is what fails. Retry on CPU.
                _whisper_model_cache.pop(key, None)
                cpu_model = WhisperModel(str(local_fw), device="cpu", compute_type="int8")
                _whisper_model_cache[key] = cpu_model
                segs, _info = cpu_model.transcribe(audio, language=language, vad_filter=False)
                segments = list(segs)
            return [{"start": float(s.start), "end": float(s.end), "text": s.text.strip()} for s in segments if s.text.strip()]
        except Exception as exc:
            errors.append(f"faster-whisper: {exc}")
    else:
        errors.append("faster-whisper: aucun modèle local complet (aucun téléchargement effectué)")
    try:
        return _openai_whisper_transcribe(wav_path, name, language)
    except Exception as exc:
        errors.append(f"openai-whisper: {exc}")
    raise MediaError("Whisper local indisponible. " + " | ".join(errors))


def _bucket_text(segments: list[dict], offset: float, w_start: float, w_end: float) -> str:
    return " ".join(
        s["text"] for s in segments
        if w_start <= s["start"] + offset < w_end
    ).strip()


def adaptive_transcript(
    audio_path: Path,
    part_start: float,
    part_end: float,
    caption_segments: list[dict],
    work_dir: Path,
    log_cb=None,
    total_duration: float | None = None,
    language: str | None = None,
    checkpoint_path: Path | None = None,
    cancel_event: threading.Event | None = None,
) -> tuple[list[dict], dict]:
    """Cross-check captions with Whisper.

    Short courses (<=2 h total) or parts without captions: Whisper over the whole part.
    Long courses (>2 h total) with captions: 60 s samples every 15 min + caption gaps.
    Loads CrisperWhisper once per part via batch worker, and checkpoints each slice.
    """
    def say(msg: str) -> None:
        if log_cb:
            log_cb(msg)

    norm_lang = _normalize_whisper_lang(language)
    duration = max(0.0, part_end - part_start)
    effective_duration = float(total_duration) if total_duration is not None and total_duration > 0 else duration
    ranges: list[tuple[float, float]] = []
    if not caption_segments or effective_duration <= FULL_WHISPER_MAX_SECONDS:
        t = part_start
        while t < part_end:
            ranges.append((t, min(t + 600, part_end)))
            t += 600
        mode = "full"
    else:
        mode = "adaptive"
        t = part_start
        while t < part_end:
            ranges.append((t, min(t + 60, part_end)))
            t += 900
        covered_end = part_start
        for seg in sorted(caption_segments, key=lambda s: s["start"]):
            if seg["start"] > covered_end + 30 and covered_end < part_end:
                ranges.append((covered_end, min(seg["start"], covered_end + 300)))
            covered_end = max(covered_end, seg["end"])
        ranges.sort()

    done_ranges: set[str] = set()
    whisper_segs: list[dict] = []
    if checkpoint_path and checkpoint_path.exists():
        try:
            ckpt = json.loads(checkpoint_path.read_text(encoding="utf-8"))
            if ckpt.get("mode") == mode and ckpt.get("part_start") == part_start and ckpt.get("part_end") == part_end:
                done_ranges = set(ckpt.get("done_ranges") or [])
                whisper_segs = list(ckpt.get("whisper_segs") or [])
                if done_ranges:
                    say(f"Reprise Whisper ({mode}) : {len(done_ranges)}/{len(ranges)} plage(s) déjà traitée(s).")
        except (OSError, ValueError):
            done_ranges, whisper_segs = set(), []

    def save_checkpoint() -> None:
        if not checkpoint_path:
            return
        tmp = checkpoint_path.with_suffix(".tmp")
        tmp.write_text(json.dumps({
            "mode": mode,
            "part_start": part_start,
            "part_end": part_end,
            "done_ranges": sorted(done_ranges),
            "whisper_segs": whisper_segs,
        }, ensure_ascii=False), encoding="utf-8")
        tmp.replace(checkpoint_path)

    say(f"Transcription ({mode}) sur {len(ranges)} plage(s)…")
    batch_session: _CrisperBatchSession | None = None
    batch_disabled = False
    consecutive_errors = 0
    pending = [(ri, rng) for ri, rng in enumerate(ranges) if (rng[1] - rng[0]) >= 3 and f"{rng[0]:.2f}-{rng[1]:.2f}" not in done_ranges]

    try:
        if pending and _crisper_setup() is not None:
            if cancel_event and cancel_event.is_set():
                raise CancelledError("Traitement annulé.")
            try:
                candidate = _CrisperBatchSession(language=norm_lang)
                batch_session = candidate.__enter__()
            except Exception as exc:
                say(f"Démarrage groupé de la transcription impossible, repli standard : {exc}")
                batch_disabled = True
                batch_session = None

        for ri, (r_start, r_end) in pending:
            if cancel_event and cancel_event.is_set():
                raise CancelledError("Traitement annulé.")
            slice_key = f"{r_start:.2f}-{r_end:.2f}"
            slice_path = work_dir / f"whisper_{ri}.wav"
            try:
                say(f"Extraction audio plage {ri+1}/{len(ranges)} ({int(r_end - r_start)} s)…")
                slice_audio(audio_path, r_start, r_end, slice_path)
                say(f"Transcription plage {ri+1}/{len(ranges)} en cours…")
                if batch_session is not None and not batch_disabled:
                    try:
                        got = batch_session.transcribe(slice_path, language=norm_lang)
                    except Exception as exc:
                        say(f"Relance ponctuelle après incident de transcription : {exc}")
                        batch_session.close()
                        batch_session = None
                        batch_disabled = True
                        got = transcribe_slice(slice_path, language=norm_lang)
                else:
                    got = transcribe_slice(slice_path, language=norm_lang)
                for s in got:
                    whisper_segs.append({"start": s["start"] + r_start, "end": s["end"] + r_start, "text": s["text"]})
                done_ranges.add(slice_key)
                consecutive_errors = 0
                save_checkpoint()
                say(f"Transcription : plage {ri+1}/{len(ranges)} terminée.")
            except CancelledError:
                raise
            except Exception as exc:
                consecutive_errors += 1
                say(f"Vérification audio indisponible sur la plage {ri+1}/{len(ranges)} : {exc}")
                if consecutive_errors >= 2:
                    say("Arrêt de la vérification audio pour cette partie après deux échecs consécutifs.")
                    break
            finally:
                slice_path.unlink(missing_ok=True)
    finally:
        if batch_session is not None:
            batch_session.close()

    merged: list[dict] = []
    report = {"mode": mode, "windows_total": 0, "windows_verified": 0, "windows_caption": 0,
              "windows_whisper": 0, "windows_divergent": 0}
    t = part_start
    while t < part_end:
        w_end = min(t + 30, part_end)
        cap_text = _bucket_text(caption_segments, 0.0, t, w_end)
        wh_text = _bucket_text(whisper_segs, 0.0, t, w_end)
        report["windows_total"] += 1
        if wh_text:
            report["windows_verified"] += 1
            ratio = text_similarity(cap_text, wh_text) if cap_text else 0.0
            if cap_text and ratio >= DIVERGENCE_THRESHOLD:
                merged.append({"start": t, "end": w_end, "text": cap_text, "source": "captions"})
                report["windows_caption"] += 1
            else:
                if cap_text:
                    report["windows_divergent"] += 1
                merged.append({"start": t, "end": w_end, "text": wh_text, "source": "whisper"})
                report["windows_whisper"] += 1
        elif cap_text:
            merged.append({"start": t, "end": w_end, "text": cap_text, "source": "captions-unverified"})
            report["windows_caption"] += 1
        t = w_end
    if checkpoint_path and checkpoint_path.exists():
        checkpoint_path.unlink(missing_ok=True)
    return merged, report


# ---------------------------------------------------------------- PDF

def extract_pdf(path: Path, assets_dir: Path, max_images: int = 40) -> list[dict]:
    from pypdf import PdfReader

    assets_dir.mkdir(parents=True, exist_ok=True)
    reader = PdfReader(str(path))
    pages: list[dict] = []
    img_count = 0
    for i, page in enumerate(reader.pages, 1):
        text = (page.extract_text() or "").strip()
        images: list[str] = []
        if img_count < max_images:
            try:
                for img in page.images:
                    if img_count >= max_images:
                        break
                    ext = (img.name.rsplit(".", 1)[-1] if "." in img.name else "jpg").lower()
                    if ext not in ("jpg", "jpeg", "png", "webp"):
                        ext = "jpg"
                    dest = assets_dir / f"page{i}_img{img_count}.{ext}"
                    try:
                        dest.write_bytes(img.data)
                        images.append(str(dest))
                        img_count += 1
                    except Exception:
                        continue
            except Exception:
                pass
        pages.append({"page": i, "text": text, "images": images})
    return pages
