"""SQLite storage for Lock-in Box (single local user, zero server database)."""
from __future__ import annotations

import contextlib
import json
import os
import sqlite3
import uuid
from collections.abc import Iterator
from datetime import datetime, timezone
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[2]


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def new_id() -> str:
    return uuid.uuid4().hex


def data_dir() -> Path:
    override = os.environ.get("LOCKINBOX_DATA_DIR")
    return Path(override) if override else PROJECT_ROOT / "data"


def db_path() -> Path:
    return data_dir() / "lockinbox.db"


def course_dir(course_id: str) -> Path:
    path = data_dir() / "courses" / course_id
    path.mkdir(parents=True, exist_ok=True)
    return path


@contextlib.contextmanager
def connect() -> Iterator[sqlite3.Connection]:
    data_dir().mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(db_path(), timeout=30.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA busy_timeout=30000")
    conn.execute("PRAGMA foreign_keys=ON")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


SCHEMA = """
CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS courses (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    source_url TEXT,
    source_file TEXT,
    language TEXT NOT NULL DEFAULT 'fr',
    target_days INTEGER,
    daily_minutes INTEGER,
    status TEXT NOT NULL DEFAULT 'created',
    outline TEXT,
    total_minutes INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS parts (
    id TEXT PRIMARY KEY,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    idx REAL NOT NULL,
    title TEXT NOT NULL,
    start_sec REAL NOT NULL DEFAULT 0,
    end_sec REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    transcript_path TEXT,
    report_path TEXT,
    error TEXT,
    UNIQUE(course_id, idx)
);
CREATE TABLE IF NOT EXISTS lessons (
    id TEXT PRIMARY KEY,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    part_id TEXT REFERENCES parts(id) ON DELETE CASCADE,
    idx REAL NOT NULL,
    kind TEXT NOT NULL DEFAULT 'lesson',
    title TEXT NOT NULL,
    objective TEXT,
    content TEXT,
    steps_json TEXT NOT NULL DEFAULT '[]',
    quiz_json TEXT NOT NULL DEFAULT '[]',
    glossary_json TEXT NOT NULL DEFAULT '[]',
    frames_json TEXT NOT NULL DEFAULT '[]',
    clips_json TEXT NOT NULL DEFAULT '[]',
    context_text TEXT,
    source_refs_json TEXT NOT NULL DEFAULT '[]',
    minutes INTEGER NOT NULL DEFAULT 25,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS progress (
    lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
    step_index INTEGER NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (lesson_id, step_index)
);
CREATE TABLE IF NOT EXISTS lesson_states (
    lesson_id TEXT PRIMARY KEY REFERENCES lessons(id) ON DELETE CASCADE,
    completed_at TEXT,
    quiz_attempts INTEGER NOT NULL DEFAULT 0,
    best_score INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS plan_days (
    lesson_id TEXT PRIMARY KEY REFERENCES lessons(id) ON DELETE CASCADE,
    day_number INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS pomodoros (
    id TEXT PRIMARY KEY,
    course_id TEXT,
    lesson_id TEXT,
    minutes INTEGER NOT NULL,
    completed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS job_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    course_id TEXT,
    part_id TEXT,
    level TEXT NOT NULL DEFAULT 'info',
    message TEXT NOT NULL,
    created_at TEXT NOT NULL
);
"""


def init_db() -> None:
    with connect() as conn:
        conn.executescript(SCHEMA)


def reset_stale_processing(course_id: str | None = None) -> list[str]:
    """Reset 'processing' rows left behind by a stopped/killed server.

    Returns the affected course ids. Safe to call at startup: a fresh
    server has no active worker threads yet.
    """
    affected: list[str] = []
    with connect() as conn:
        if course_id:
            rows = conn.execute("SELECT id FROM courses WHERE id=? AND status='processing'", (course_id,)).fetchall()
        else:
            rows = conn.execute("SELECT id FROM courses WHERE status='processing'").fetchall()
        affected = [r["id"] for r in rows]
        for cid in affected:
            conn.execute("UPDATE parts SET status='pending' WHERE course_id=? AND status='processing'", (cid,))
            ready = conn.execute("SELECT COUNT(*) n FROM parts WHERE course_id=? AND status='ready'", (cid,)).fetchone()["n"]
            conn.execute(
                "UPDATE courses SET status=? WHERE id=?",
                ("partial" if ready else "created", cid),
            )
        conn.commit()
    for cid in affected:
        log(cid, None, "warn", "Traitement interrompu (arrêt du serveur) — tu peux le relancer.")
    return affected


def log(course_id: str | None, part_id: str | None, level: str, message: str) -> None:
    with connect() as conn:
        conn.execute(
            "INSERT INTO job_logs(course_id, part_id, level, message, created_at) VALUES(?,?,?,?,?)",
            (course_id, part_id, level, message, now_iso()),
        )


def get_logs(course_id: str, limit: int = 120) -> list[dict]:
    with connect() as conn:
        rows = conn.execute(
            "SELECT * FROM job_logs WHERE course_id=? ORDER BY id DESC LIMIT ?",
            (course_id, limit),
        ).fetchall()
    return [dict(r) for r in reversed(rows)]


def get_setting(key: str, default=None):
    with connect() as conn:
        row = conn.execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
    if row is None:
        return default
    try:
        return json.loads(row["value"])
    except (TypeError, ValueError):
        return row["value"]


def set_setting(key: str, value) -> None:
    with connect() as conn:
        conn.execute(
            "INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            (key, json.dumps(value, ensure_ascii=False)),
        )
