"""Daily planning: slice lessons into study days from a target in days."""
from __future__ import annotations

import json

from . import store


def estimate_lesson_minutes(lesson: dict) -> int:
    stored = lesson.get("minutes") or 0
    if stored:
        return int(stored)
    words = len((lesson.get("content") or "").split())
    try:
        steps = len(json.loads(lesson.get("steps_json") or "[]"))
    except (TypeError, ValueError):
        steps = 0
    return max(10, min(120, 10 + steps * 5 + words // 150))


def compute_plan(lessons: list[dict], target_days: int | None, daily_minutes: int | None) -> dict:
    """Return {'days': {lesson_id: day}, 'daily_budget': int, 'days_needed': int, 'total_minutes': int}."""
    ordered = sorted(
        lessons,
        key=lambda l: (l.get("part_idx") or 0, float(l.get("idx") or 0), l.get("created_at") or "", l.get("id") or ""),
    )
    total = sum(estimate_lesson_minutes(l) for l in ordered)
    if not ordered:
        return {"days": {}, "daily_budget": daily_minutes or 60, "days_needed": 0, "total_minutes": 0}
    if daily_minutes:
        budget = max(10, int(daily_minutes))
    elif target_days and int(target_days) > 0:
        budget = max(15, -(-total // int(target_days)))  # ceil
    else:
        budget = 60
    days: dict[str, int] = {}
    day = 1
    used = 0
    for lesson in ordered:
        mins = estimate_lesson_minutes(lesson)
        if used > 0 and used + mins > budget:
            day += 1
            used = 0
        days[lesson["id"]] = day
        used += mins
    return {"days": days, "daily_budget": budget, "days_needed": day, "total_minutes": total}


def read_course_plan(course_id: str) -> dict:
    """Read-only plan computation (never mutates SQLite on GET requests)."""
    with store.connect() as conn:
        course = conn.execute("SELECT * FROM courses WHERE id=?", (course_id,)).fetchone()
        if course is None:
            return {"days": {}, "daily_budget": 60, "days_needed": 0, "total_minutes": 0}
        rows = conn.execute(
            "SELECT l.*, p.idx AS part_idx FROM lessons l LEFT JOIN parts p ON p.id=l.part_id "
            "WHERE l.course_id=? ORDER BY COALESCE(p.idx, 0), l.idx, l.created_at, l.id",
            (course_id,),
        ).fetchall()
    lessons = [dict(r) for r in rows]
    return compute_plan(lessons, course["target_days"], course["daily_minutes"])


def replan_course(course_id: str) -> dict:
    with store.connect() as conn:
        course = conn.execute("SELECT * FROM courses WHERE id=?", (course_id,)).fetchone()
        if course is None:
            return {"days": {}, "daily_budget": 60, "days_needed": 0, "total_minutes": 0}
        rows = conn.execute(
            "SELECT l.*, p.idx AS part_idx FROM lessons l LEFT JOIN parts p ON p.id=l.part_id "
            "WHERE l.course_id=? ORDER BY COALESCE(p.idx, 0), l.idx, l.created_at, l.id",
            (course_id,),
        ).fetchall()
        lessons = [dict(r) for r in rows]
        plan = compute_plan(lessons, course["target_days"], course["daily_minutes"])
        conn.execute("DELETE FROM plan_days WHERE lesson_id IN (SELECT id FROM lessons WHERE course_id=?)", (course_id,))
        for lesson_id, day in plan["days"].items():
            conn.execute("INSERT INTO plan_days(lesson_id, day_number) VALUES(?,?)", (lesson_id, day))
        conn.execute("UPDATE courses SET total_minutes=? WHERE id=?", (plan["total_minutes"], course_id))
    return plan
