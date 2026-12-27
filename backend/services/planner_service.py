import json
import math
from datetime import date, datetime, timedelta
from backend.config import (
    DEFAULT_INTEREST_SQUEEZE_DAYS,
    DEFAULT_LONG_TERM_STALE_DAYS,
)
from backend.db import get_conn
from backend.services.english import get_english_day, normalize_english_profile
from backend.services.personal_skill import personal_settings, save_personal_settings
from backend.services.math_plan import get_math_plan, record_math_output
from backend.services.english_review import REVIEW_TITLE
from backend.services.note_tasks import save_note_tasks

WEEKDAY_CN = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]
RELATIVE_DAY_LABELS = {0: "今天", 1: "明天", 2: "后天", 3: "大后天"}
ROUTINE_DOMAINS = {"listening": "英语听力", "math": "数学", "thesis": "论文", "exercise": "体育锻炼"}
ROUTINES = [
    ("体育锻炼与洗澡", 2.0, ("exercise",)),
]
EXERCISE_WINDOWS = {"16:00": "18:00", "19:30": "21:30"}


def is_manual_grading(item):
    title = item["title"]
    return "批改作业" in title or "改作业" in title or (
        "批改" in title and ("作业" in title or item["sub_mode"] == "part_time")
    )


def _is_exercise_day(conn, day):
    anchor = conn.execute("SELECT exercise_start FROM routine_settings WHERE id = 1").fetchone()[0]
    days = (day - date.fromisoformat(anchor)).days
    return days >= 0 and days % 2 == 0


def save_exercise_window(payload):
    try:
        day = date.fromisoformat(payload.get("date"))
    except (TypeError, ValueError):
        raise ValueError("请选择有效日期") from None
    if not date.today() <= day <= date.today() + timedelta(days=3):
        raise ValueError("请选择今天至未来 3 天的锻炼日")
    start = payload.get("start")
    if not isinstance(start, str) or start not in EXERCISE_WINDOWS:
        raise ValueError("请选择 16:00–18:00 或 19:30–21:30")
    with get_conn() as conn:
        if not _is_exercise_day(conn, day):
            raise ValueError("请选择固定锻炼日")
        conn.execute(
            "INSERT INTO exercise_windows VALUES (?, ?) ON CONFLICT(plan_date) DO UPDATE SET start_time = excluded.start_time",
            (day.isoformat(), start),
        )
    return {"start": start, "end": EXERCISE_WINDOWS[start]}


def routine_matches(row, activities) -> bool:
    domain = row["domain"] or ""
    groups = {
        "math": "数学" in domain,
        "thesis": "论文" in domain,
        "exercise": "锻炼" in domain or row["sub_mode"] == "body",
    }
    return any(groups[activity] for activity in activities)


def _day_routines(conn, target_date, slots):
    if not _is_exercise_day(conn, target_date):
        return []
    due = ROUTINES
    window = conn.execute(
        "SELECT start_time FROM exercise_windows WHERE plan_date = ?", (target_date.isoformat(),)
    ).fetchone()
    outputs = conn.execute(
        """
        SELECT o.domain, i.sub_mode FROM outputs o
        LEFT JOIN items i ON i.id = o.item_id WHERE o.log_date = ?
        """,
        (target_date.isoformat(),),
    ).fetchall()
    routines = []
    for title, hours, activities in due:
        matching_slots = [slot for slot in slots if routine_matches(slot, activities)]
        done = any(slot["status"] == "done" for slot in matching_slots)
        done = done or any(routine_matches(output, activities) for output in outputs)
        routines.append({
            "title": title,
            "minutes": int(hours * 60),
            "hours": hours,
            "remaining_hours": 0 if done else max(0, hours - sum(
                slot["planned_hours"] for slot in matching_slots if slot["status"] == "planned"
            )),
            "date": target_date.isoformat(),
            "window_start": window["start_time"] if window else "",
            "windows": EXERCISE_WINDOWS,
            "activities": activities,
            "status": "done" if done else "scheduled" if any(
                slot["status"] == "planned" for slot in matching_slots
            ) else "reserved",
        })
    return routines


def _default_capacity(conn) -> float:
    return conn.execute("SELECT default_available_hours FROM planner_settings WHERE id = 1").fetchone()[0]


def _validate_capacity(value) -> float:
    try:
        if isinstance(value, bool):
            raise ValueError
        hours = float(value)
    except (TypeError, ValueError, OverflowError):
        raise ValueError("请输入 0 到 14 小时之间的可用时长") from None
    if not 0 <= hours <= 14:
        raise ValueError("请输入 0 到 14 小时之间的可用时长")
    return round(hours, 2)


def get_planner_settings() -> dict:
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM planner_settings WHERE id = 1").fetchone()
        return {"default_available_hours": row["default_available_hours"], "english_profile": row["english_profile"], "personal": personal_settings(conn)}


def save_planner_settings(value, english_profile=None, personal=None) -> dict:
    hours = _validate_capacity(value)
    profile = normalize_english_profile(english_profile) if english_profile is not None else None
    with get_conn() as conn:
        conn.execute("UPDATE planner_settings SET default_available_hours = ?, english_profile = COALESCE(?, english_profile) WHERE id = 1", (hours, profile))
        save_personal_settings(conn, personal)
    return get_planner_settings()


def sync_overdue_slots_to_triage() -> int:
    """原则 5：过往未完成的计划绝不自动顺延到今天，统一转为 needs_triage（待重新评估）。"""
    today_str = date.today().isoformat()
    with get_conn() as conn:
        cur = conn.execute(
            """
            UPDATE daily_slots
            SET status = 'needs_triage'
            WHERE plan_date < ? AND status = 'planned'
            """,
            (today_str,),
        )
        return cur.rowcount


def get_active_cycle(conn):
    row = conn.execute("SELECT * FROM cycles WHERE status = 'active' ORDER BY id DESC LIMIT 1").fetchone()
    if not row:
        row = conn.execute("SELECT * FROM cycles ORDER BY id DESC LIMIT 1").fetchone()
    return row


def _build_day_summary(conn, target_date: date, offset_days: int) -> dict:
    date_str = target_date.isoformat()
    cap_row = conn.execute("SELECT * FROM daily_capacities WHERE plan_date = ?", (date_str,)).fetchone()

    default_hours = _default_capacity(conn)
    uses_default = cap_row is None or bool(cap_row["use_default_capacity"])
    available_hours = default_hours if uses_default else cap_row["available_hours"]
    energy_level = cap_row["energy_level"] if cap_row else "normal"
    is_going_out = bool(cap_row["is_going_out"]) if cap_row else False
    outing_note = cap_row["outing_note"] if cap_row else ""
    unexpected_tasks = cap_row["unexpected_tasks"] if cap_row else ""
    confirmed_ahead = bool(cap_row["confirmed_ahead"]) if cap_row else False

    slots = conn.execute(
        """
        SELECT ds.*, i.title, i.domain, i.track_type, i.sub_mode, r.start_time AS reminder_time,
               i.deadline, i.resume_anchor, i.deliverable, n.due_time, n.completed_at
        FROM daily_slots ds
        JOIN items i ON ds.item_id = i.id
        LEFT JOIN slot_reminders r ON r.slot_id = ds.id
        LEFT JOIN note_deadlines n ON n.slot_id = ds.id
        WHERE ds.plan_date = ? AND ds.status IN ('planned', 'done')
        ORDER BY CASE WHEN ds.status = 'planned' THEN 0 ELSE 1 END,
                 n.due_time IS NULL, n.due_time, ds.id ASC
        """,
        (date_str,),
    ).fetchall()

    routines = _day_routines(conn, target_date, slots)
    english = get_english_day(conn, date_str)
    math_plan = get_math_plan(conn, target_date)
    math_hours = sum(block["hours"] for block in math_plan if not block["done"])
    dismissed = conn.execute(
        """
        SELECT s.note FROM daily_slots s JOIN note_deadlines n ON n.slot_id = s.id
        WHERE s.plan_date = ? AND s.status = 'dropped'
        """,
        (date_str,),
    ).fetchall()
    english_minutes = sum(activity["minutes"] for activity in english if activity["record"] is None)
    planned_hours = sum(s["planned_hours"] for s in slots if s["status"] == "planned")
    planned_hours += sum(r["remaining_hours"] for r in routines)
    planned_hours += english_minutes / 60
    planned_hours += math_hours
    planned_hours = round(planned_hours, 2)
    return {
        "plan_date": date_str,
        "offset_days": offset_days,
        "relative_label": RELATIVE_DAY_LABELS.get(offset_days, f"+{offset_days}天"),
        "weekday_label": WEEKDAY_CN[target_date.weekday()],
        "available_hours": round(available_hours, 2),
        "default_available_hours": default_hours,
        "uses_default_capacity": uses_default,
        "planned_hours": round(planned_hours, 2),
        "overloaded": planned_hours > available_hours,
        "energy_level": energy_level,
        "is_going_out": is_going_out,
        "outing_note": outing_note,
        "unexpected_tasks": unexpected_tasks,
        "confirmed_ahead": confirmed_ahead,
        "slots": [dict(s) for s in slots],
        "dismissed_note_titles": [row["note"] for row in dismissed],
        "routines": routines,
        "english": english,
        "english_minutes": english_minutes,
        "math_plan": math_plan,
        "math_hours": math_hours,
    }


def get_horizon(days: int = 3) -> dict:
    """获取今日 + 未来 2~3 天的短期预演与问询状态。"""
    sync_overdue_slots_to_triage()
    today = date.today()
    with get_conn() as conn:
        day_list = [_build_day_summary(conn, today + timedelta(days=i), i) for i in range(days + 1)]
        unconfirmed = [d for d in day_list[1:] if not d["confirmed_ahead"]]
        proposals = conn.execute(
            "SELECT * FROM ai_proposals WHERE status = 'pending' AND title != ? ORDER BY id DESC",
            (REVIEW_TITLE,),
        ).fetchall()
        return {
            "days": day_list,
            "unconfirmed_count": len(unconfirmed),
            "pending_proposals": [dict(p) for p in proposals],
        }


def save_day_checkin(payload: dict) -> dict:
    """
    保存某天（尤其是未来 2~3 天）的短期安排问询：
    - 是否出门 & 出门事项
    - 突发性短期任务（如填写了新任务标题，自动加入短期轨道并排入当天日程槽）
    - 当天真实可用专注小时数
    """
    plan_date = payload.get("plan_date") or date.today().isoformat()
    uses_default = payload.get("use_default_capacity") is True or "available_hours" not in payload
    energy_level = payload.get("energy_level") or "normal"
    is_going_out = 1 if payload.get("is_going_out") else 0
    outing_note = (payload.get("outing_note") or "").strip()
    unexpected_tasks = (payload.get("unexpected_tasks") or "").strip()
    new_task_title = (payload.get("new_task_title") or "").strip()
    new_task_hours = float(payload.get("new_task_hours") or 1.0)

    with get_conn() as conn:
        available_hours = _default_capacity(conn) if uses_default else _validate_capacity(payload["available_hours"])
        conn.execute(
            """
            INSERT INTO daily_capacities (
                plan_date, available_hours, use_default_capacity, energy_level,
                is_going_out, outing_note, unexpected_tasks, confirmed_ahead, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, 1, datetime('now', 'localtime'))
            ON CONFLICT(plan_date) DO UPDATE SET
                available_hours = excluded.available_hours,
                use_default_capacity = excluded.use_default_capacity,
                energy_level = excluded.energy_level,
                is_going_out = excluded.is_going_out,
                outing_note = excluded.outing_note,
                unexpected_tasks = excluded.unexpected_tasks,
                confirmed_ahead = 1,
                updated_at = datetime('now', 'localtime')
            """,
            (plan_date, available_hours, int(uses_default), energy_level, is_going_out, outing_note, unexpected_tasks),
        )

        created_slot = None
        if new_task_title:
            cycle = get_active_cycle(conn)
            cur = conn.execute(
                """
                INSERT INTO items (
                    title, domain, track_type, sub_mode, cycle_id, cycle_role,
                    status, deadline, estimated_hours, deliverable
                )
                VALUES (?, '突发/临时安排', 'short_term', 'normal', ?, 'focus', 'active', ?, ?, '提前问询录入的短期事项')
                """,
                (new_task_title, cycle["id"] if cycle else None, plan_date, new_task_hours),
            )
            item_id = cur.lastrowid
            slot_cur = conn.execute(
                """
                INSERT INTO daily_slots (plan_date, item_id, slot_type, planned_hours, status, note)
                VALUES (?, ?, 'errand', ?, 'planned', '提前问询新增突发任务')
                """,
                (plan_date, item_id, new_task_hours),
            )
            created_slot = slot_cur.lastrowid

        if "note_tasks" in payload:
            cycle = get_active_cycle(conn)
            save_note_tasks(conn, plan_date, payload["note_tasks"], payload.get("remove_note_slots", []),
                            cycle["id"] if cycle else None)
        target = date.fromisoformat(plan_date)
        offset = (target - date.today()).days
        return {
            "day": _build_day_summary(conn, target, offset),
            "created_slot_id": created_slot,
        }


def get_today_dashboard() -> dict:
    sync_overdue_slots_to_triage()
    today = date.today()
    today_str = today.isoformat()

    with get_conn() as conn:
        today_summary = _build_day_summary(conn, today, 0)
        horizon_days = [_build_day_summary(conn, today + timedelta(days=i), i) for i in range(1, 4)]
        unconfirmed_horizon = [d for d in horizon_days if not d["confirmed_ahead"]]

        triage_items = conn.execute(
            """
            SELECT ds.*, i.title, i.domain, i.track_type, i.defer_count
            FROM daily_slots ds
            JOIN items i ON ds.item_id = i.id
            WHERE ds.status = 'needs_triage'
            ORDER BY ds.plan_date DESC, ds.id ASC
            """
        ).fetchall()

        today_outputs = conn.execute(
            "SELECT * FROM outputs WHERE log_date = ? ORDER BY id DESC", (today_str,)
        ).fetchall()
        proposals = conn.execute(
            "SELECT * FROM ai_proposals WHERE status = 'pending' AND title != ? ORDER BY id DESC",
            (REVIEW_TITLE,),
        ).fetchall()

        signals = compute_track_signals(conn, today)

        return {
            "today": today_str,
            "capacity": {
                "available_hours": today_summary["available_hours"],
                "default_available_hours": today_summary["default_available_hours"],
                "uses_default_capacity": today_summary["uses_default_capacity"],
                "planned_hours": today_summary["planned_hours"],
                "overloaded": today_summary["overloaded"],
                "energy_level": today_summary["energy_level"],
                "is_going_out": today_summary["is_going_out"],
                "outing_note": today_summary["outing_note"],
            },
            "slots": today_summary["slots"],
            "routines": today_summary["routines"],
            "english": today_summary["english"],
            "math_plan": today_summary["math_plan"],
            "triage": [dict(t) for t in triage_items],
            "today_outputs": [dict(o) for o in today_outputs],
            "pending_proposals": [dict(p) for p in proposals],
            "unconfirmed_horizon": unconfirmed_horizon,
            "signals": signals,
        }


def compute_track_signals(conn, today: date) -> dict:
    """按 4 大轨道差异化计算温和信号（原则 2 & 6）。"""
    items = conn.execute("SELECT * FROM items WHERE status = 'active'").fetchall()
    ddl_alerts = []
    budget_alerts = []
    stale_long_term = []
    squeezed_interests = []
    necessity_reviews = []

    for it in items:
        if it["defer_count"] >= 2:
            necessity_reviews.append(
                {
                    "id": it["id"],
                    "title": it["title"],
                    "defer_count": it["defer_count"],
                    "domain": it["domain"],
                }
            )

        if it["track_type"] == "short_term":
            if it["deadline"]:
                days_left = (date.fromisoformat(it["deadline"]) - today).days
                if days_left <= 3:
                    ddl_alerts.append(
                        {"id": it["id"], "title": it["title"], "days_left": days_left, "deadline": it["deadline"]}
                    )
            if it["max_budget_hours"] is not None and it["actual_hours"] >= it["max_budget_hours"]:
                budget_alerts.append(
                    {
                        "id": it["id"],
                        "title": it["title"],
                        "actual_hours": it["actual_hours"],
                        "max_budget_hours": it["max_budget_hours"],
                    }
                )

        elif it["track_type"] == "long_term" and it["cycle_role"] != "paused":
            threshold = it["stale_threshold_days"] or DEFAULT_LONG_TERM_STALE_DAYS
            days_since = _days_since_touch(it["last_touched_at"], it["created_at"], today)
            if days_since >= threshold:
                stale_long_term.append(
                    {
                        "id": it["id"],
                        "title": it["title"],
                        "domain": it["domain"],
                        "days_since": days_since,
                        "resume_anchor": it["resume_anchor"],
                        "sub_mode": it["sub_mode"],
                    }
                )

        elif it["track_type"] == "interest":
            threshold = it["stale_threshold_days"] or DEFAULT_INTEREST_SQUEEZE_DAYS
            days_since = _days_since_touch(it["last_touched_at"], it["created_at"], today)
            if days_since >= threshold:
                squeezed_interests.append(
                    {
                        "id": it["id"],
                        "title": it["title"],
                        "domain": it["domain"],
                        "days_since": days_since,
                        "sub_mode": it["sub_mode"],
                    }
                )

    return {
        "ddl_alerts": ddl_alerts,
        "budget_alerts": budget_alerts,
        "stale_long_term": stale_long_term,
        "squeezed_interests": squeezed_interests,
        "necessity_reviews": necessity_reviews,
    }


def _days_since_touch(last_touched_at: str, created_at: str, today: date) -> int:
    ref = last_touched_at or created_at
    if not ref:
        return 0
    ref_date = date.fromisoformat(ref[:10])
    return max(0, (today - ref_date).days)


def capture_item(payload: dict) -> dict:
    """原则 1：随时进入系统，仅 title 必填，不要求填写执行时间。"""
    title = (payload.get("title") or "").strip()
    if not title:
        raise ValueError("title 不能为空")

    track_type = payload.get("track_type") or "inbox"
    domain = (payload.get("domain") or "未分类").strip()
    sub_mode = payload.get("sub_mode") or "normal"
    status = "dormant" if track_type == "idea" else "active"
    notes = _normalize_task_notes(payload.get("notes", ""))

    with get_conn() as conn:
        cycle = get_active_cycle(conn)
        cycle_id = cycle["id"] if (cycle and track_type in ("short_term", "long_term", "interest")) else None
        cur = conn.execute(
            """
            INSERT INTO items (
                title, domain, track_type, sub_mode, cycle_id, status,
                deadline, estimated_hours, max_budget_hours, deliverable, resume_anchor, notes
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                title,
                domain,
                track_type,
                sub_mode,
                cycle_id,
                status,
                payload.get("deadline") or None,
                payload.get("estimated_hours"),
                payload.get("max_budget_hours"),
                payload.get("deliverable") or "",
                payload.get("resume_anchor") or "",
                notes,
            ),
        )
        row = conn.execute("SELECT * FROM items WHERE id = ?", (cur.lastrowid,)).fetchone()
        return dict(row)


def _normalize_task_notes(value) -> str:
    if not isinstance(value, str) or len(value.strip()) > 1000:
        raise ValueError("任务备注须为 1000 字以内的文本")
    return value.strip()


def update_item(item_id: int, payload: dict) -> dict:
    allowed = {
        "title",
        "domain",
        "track_type",
        "sub_mode",
        "cycle_id",
        "cycle_role",
        "status",
        "deadline",
        "estimated_hours",
        "max_budget_hours",
        "deliverable",
        "resume_anchor",
        "notes",
        "stale_threshold_days",
    }
    updates = {k: v for k, v in payload.items() if k in allowed}
    if not updates:
        raise ValueError("没有可更新的字段")
    if "notes" in updates:
        updates["notes"] = _normalize_task_notes(updates["notes"])

    for field in ("title", "domain", "deliverable", "resume_anchor"):
        if field in updates:
            value = updates[field]
            if not isinstance(value, str):
                raise ValueError("任务的文字信息格式不正确")
            updates[field] = value.strip()
    if "title" in updates and not updates["title"]:
        raise ValueError("标题不能为空")
    if "domain" in updates and not updates["domain"]:
        updates["domain"] = "未分类"
    for field in ("estimated_hours", "max_budget_hours"):
        if field not in updates or updates[field] is None:
            continue
        try:
            value = updates[field]
            if isinstance(value, bool):
                raise ValueError
            hours = float(value)
            if not math.isfinite(hours) or hours < 0:
                raise ValueError
        except (TypeError, ValueError, OverflowError):
            raise ValueError("耗时和预算必须是非负数字，或留空") from None
        updates[field] = hours
    if "deadline" in updates:
        raw_deadline = updates["deadline"]
        try:
            updates["deadline"] = date.fromisoformat(raw_deadline).isoformat() if raw_deadline else None
        except (TypeError, ValueError):
            raise ValueError("请输入有效的截止日期") from None

    tracks = {
        "inbox": {"normal"}, "short_term": {"normal", "part_time"},
        "long_term": {"normal", "daily_touch"}, "interest": {"normal", "body", "vitality"},
        "idea": {"normal"},
    }
    if "track_type" in updates and (not isinstance(updates["track_type"], str) or updates["track_type"] not in tracks):
        raise ValueError("请选择有效的任务分类")

    with get_conn() as conn:
        conn.execute("BEGIN IMMEDIATE")
        current = conn.execute("SELECT * FROM items WHERE id = ? AND status != 'archived'", (item_id,)).fetchone()
        if not current:
            raise ValueError("任务不存在或已删除")
        track = updates.get("track_type", current["track_type"])
        if track != current["track_type"]:
            if track == "idea":
                open_slots = conn.execute(
                    "SELECT 1 FROM daily_slots WHERE item_id = ? AND status IN ('planned', 'needs_triage') LIMIT 1",
                    (item_id,),
                ).fetchone()
                if open_slots and payload.get("remove_pending_slots") is not True:
                    raise ValueError("这项任务仍有待执行日程，请确认移除后再转为 Idea。")
                conn.execute(
                    "UPDATE daily_slots SET status = 'dropped' WHERE item_id = ? AND status IN ('planned', 'needs_triage')",
                    (item_id,),
                )
            updates["status"] = "dormant" if track == "idea" else "active"
            if track in ("idea", "inbox"):
                updates["cycle_id"] = None
                updates["cycle_role"] = None
            elif not current["cycle_id"]:
                cycle = get_active_cycle(conn)
                updates["cycle_id"] = cycle["id"] if cycle else None
            if "sub_mode" not in updates and current["sub_mode"] not in tracks[track]:
                updates["sub_mode"] = "normal"
        if "sub_mode" in updates and (not isinstance(updates["sub_mode"], str) or updates["sub_mode"] not in tracks[track]):
            raise ValueError("任务子类型与当前分类不匹配")

        set_clause = ", ".join(f"{key} = ?" for key in updates)
        conn.execute(
            f"UPDATE items SET {set_clause}, updated_at = datetime('now', 'localtime') WHERE id = ?",
            [*updates.values(), item_id],
        )
        return dict(conn.execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone())


def archive_item(item_id: int) -> dict:
    with get_conn() as conn:
        updated = conn.execute(
            "UPDATE items SET status = 'archived', updated_at = datetime('now', 'localtime') WHERE id = ?",
            (item_id,),
        )
        if not updated.rowcount:
            raise ValueError("任务不存在")
        conn.execute(
            """
            UPDATE daily_slots SET status = 'dropped'
            WHERE item_id = ? AND status IN ('planned', 'needs_triage')
            """,
            (item_id,),
        )
        return {"deleted": item_id}


def set_daily_capacity(available_hours: float, energy_level: str = "normal", plan_date: str = None) -> dict:
    hours = _validate_capacity(available_hours)
    target_date = plan_date or date.today().isoformat()
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO daily_capacities (plan_date, available_hours, energy_level, updated_at)
            VALUES (?, ?, ?, datetime('now', 'localtime'))
            ON CONFLICT(plan_date) DO UPDATE SET
                available_hours = excluded.available_hours,
                use_default_capacity = 0,
                energy_level = excluded.energy_level,
                updated_at = datetime('now', 'localtime')
            """,
            (target_date, hours, energy_level),
        )
        row = conn.execute("SELECT * FROM daily_capacities WHERE plan_date = ?", (target_date,)).fetchone()
        return dict(row)


def _set_slot_reminder(conn, slot, reminder_time):
    if conn.execute("SELECT 1 FROM note_deadlines WHERE slot_id = ?", (slot["id"],)).fetchone():
        raise ValueError("这项待办已有截止提醒，请在「近 3 日预排」修改截止时间")
    existing = conn.execute("SELECT * FROM slot_reminders WHERE slot_id = ?", (slot["id"],)).fetchone()
    if not reminder_time:
        if existing:
            conn.execute("UPDATE daily_slots SET planned_hours = ? WHERE id = ?",
                         (existing["original_hours"], slot["id"]))
            conn.execute("DELETE FROM slot_reminders WHERE slot_id = ?", (slot["id"],))
        return None

    target_date = slot["plan_date"]
    try:
        start = datetime.strptime(f"{target_date} {reminder_time}", "%Y-%m-%d %H:%M")
    except ValueError:
        raise ValueError("提醒时间格式应为 HH:MM") from None
    reminder_time = start.strftime("%H:%M")
    if existing and reminder_time == existing["start_time"]:
        return reminder_time
    if start < datetime.now().replace(second=0, microsecond=0):
        raise ValueError("请选择尚未过去的提醒时间")
    end = start + timedelta(minutes=40)
    if end.date() != start.date() and end.time() != datetime.min.time():
        raise ValueError("请为任务在当天留足 40 分钟")
    starts = conn.execute(
        """
        SELECT r.start_time FROM slot_reminders r JOIN daily_slots s ON s.id = r.slot_id
        WHERE s.plan_date = ? AND s.status = 'planned' AND s.id != ?
        """,
        (target_date, slot["id"]),
    ).fetchall()
    for row in starts:
        other = datetime.strptime(f"{target_date} {row['start_time']}", "%Y-%m-%d %H:%M")
        if start < other + timedelta(minutes=40) and other < end:
            raise ValueError("这 40 分钟与另一个提醒重叠，请换个时间")
    conn.execute(
        """
        INSERT INTO slot_reminders (slot_id, start_time, original_hours) VALUES (?, ?, ?)
        ON CONFLICT(slot_id) DO UPDATE SET start_time = excluded.start_time, notified_at = NULL
        """,
        (slot["id"], reminder_time, slot["planned_hours"]),
    )
    conn.execute("UPDATE daily_slots SET planned_hours = ? WHERE id = ?", (40 / 60, slot["id"]))
    return reminder_time


def update_slot_reminder(slot_id, reminder_time):
    with get_conn() as conn:
        conn.execute("BEGIN IMMEDIATE")
        slot = conn.execute("SELECT * FROM daily_slots WHERE id = ? AND status = 'planned'", (slot_id,)).fetchone()
        if not slot:
            raise ValueError("找不到待执行日程，请刷新后再试")
        return {"reminder_time": _set_slot_reminder(conn, slot, reminder_time)}


def add_daily_slot(
    item_id: int,
    planned_hours: float = 1.0,
    slot_type: str = "main",
    note: str = "",
    plan_date: str = None,
    reminder_time: str = None,
) -> dict:
    target_date = plan_date or date.today().isoformat()
    with get_conn() as conn:
        conn.execute("BEGIN IMMEDIATE")
        item = conn.execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone()
        if not item or item["status"] == "archived":
            raise ValueError("任务不存在或已删除")
        if item["track_type"] == "idea":
            raise ValueError("Idea 收集池项目不能直接排入日程，请先转为正式任务")
        cur = conn.execute(
            """
            INSERT INTO daily_slots (plan_date, item_id, slot_type, planned_hours, status, note)
            VALUES (?, ?, ?, ?, 'planned', ?)
            """,
            (target_date, item_id, slot_type, planned_hours, note),
        )
        row = conn.execute("SELECT * FROM daily_slots WHERE id = ?", (cur.lastrowid,)).fetchone()
        if reminder_time:
            reminder_time = _set_slot_reminder(conn, row, reminder_time)
            row = conn.execute("SELECT * FROM daily_slots WHERE id = ?", (cur.lastrowid,)).fetchone()
        return {**dict(row), "reminder_time": reminder_time}


def remove_daily_slot(slot_id: int) -> dict:
    with get_conn() as conn:
        conn.execute("DELETE FROM daily_slots WHERE id = ?", (slot_id,))
        return {"deleted": slot_id}


def resolve_triage(slot_id: int, decision: str, new_hours: float = None) -> dict:
    today_str = date.today().isoformat()
    with get_conn() as conn:
        conn.execute("BEGIN IMMEDIATE")
        slot = conn.execute("SELECT * FROM daily_slots WHERE id = ?", (slot_id,)).fetchone()
        if not slot or slot["status"] != "needs_triage":
            raise ValueError("分诊记录不存在或已处理")

        item_id = slot["item_id"]
        if decision == "reschedule":
            conn.execute("UPDATE daily_slots SET status = 'rescheduled' WHERE id = ?", (slot_id,))
            conn.execute(
                "INSERT INTO daily_slots (plan_date, item_id, slot_type, planned_hours, status, note) VALUES (?, ?, ?, ?, 'planned', '分诊后重新安排')",
                (today_str, item_id, slot["slot_type"], slot["planned_hours"]),
            )
            conn.execute(
                "UPDATE items SET defer_count = defer_count + 1, updated_at = datetime('now', 'localtime') WHERE id = ?",
                (item_id,),
            )
        elif decision == "shrink":
            shrunk_h = new_hours if new_hours and new_hours > 0 else max(0.3, round(slot["planned_hours"] / 2, 1))
            conn.execute("UPDATE daily_slots SET status = 'shrunk' WHERE id = ?", (slot_id,))
            conn.execute(
                "INSERT INTO daily_slots (plan_date, item_id, slot_type, planned_hours, status, note) VALUES (?, ?, 'touch', ?, 'planned', '缩小粒度后重启')",
                (today_str, item_id, shrunk_h),
            )
        elif decision == "defer_cycle":
            conn.execute("UPDATE daily_slots SET status = 'deferred' WHERE id = ?", (slot_id,))
            conn.execute(
                "UPDATE items SET cycle_role = 'paused', defer_count = defer_count + 1, updated_at = datetime('now', 'localtime') WHERE id = ?",
                (item_id,),
            )
        elif decision == "drop":
            conn.execute("UPDATE daily_slots SET status = 'dropped' WHERE id = ?", (slot_id,))
            conn.execute(
                "UPDATE items SET status = 'archived', updated_at = datetime('now', 'localtime') WHERE id = ?",
                (item_id,),
            )
        else:
            raise ValueError("未知的分诊决策类型")

        return {"slot_id": slot_id, "decision": decision}


def log_output(payload: dict) -> dict:
    if payload.get("math_period"):
        return record_math_output(payload)
    summary = (payload.get("summary") or "").strip()
    if not summary:
        raise ValueError("请填写实际产出内容")

    item_id = payload.get("item_id")
    slot_id = payload.get("slot_id")
    routine = payload.get("routine")
    if routine and (routine not in ROUTINE_DOMAINS or item_id or slot_id):
        raise ValueError("无效的日常安排")
    hours_spent = float(payload.get("hours_spent") or 0.0)
    today_str = date.today().isoformat()
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    with get_conn() as conn:
        cycle = get_active_cycle(conn)
        cycle_id = cycle["id"] if cycle else None
        domain = ROUTINE_DOMAINS.get(routine) or payload.get("domain") or "其他"

        if routine in ("listening", "exercise"):
            sub_mode = "daily_touch" if routine == "listening" else "body"
            linked_item = conn.execute(
                "SELECT id FROM items WHERE status = 'active' AND sub_mode = ? ORDER BY id LIMIT 1",
                (sub_mode,),
            ).fetchone()
            if linked_item:
                item_id = linked_item["id"]

        if item_id:
            item = conn.execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone()
            if item:
                if not routine:
                    domain = item["domain"]
                new_anchor = payload.get("resume_anchor")
                if new_anchor is not None and new_anchor.strip():
                    conn.execute(
                        """
                        UPDATE items
                        SET actual_hours = actual_hours + ?,
                            last_touched_at = ?,
                            resume_anchor = ?,
                            updated_at = datetime('now', 'localtime')
                        WHERE id = ?
                        """,
                        (hours_spent, now_str, new_anchor.strip(), item_id),
                    )
                else:
                    conn.execute(
                        """
                        UPDATE items
                        SET actual_hours = actual_hours + ?,
                            last_touched_at = ?,
                            updated_at = datetime('now', 'localtime')
                        WHERE id = ?
                        """,
                        (hours_spent, now_str, item_id),
                    )

        if slot_id:
            slot = conn.execute(
                "UPDATE daily_slots SET status = 'done' WHERE id = ? AND item_id = ? AND status = 'planned'",
                (slot_id, item_id),
            )
            if not slot.rowcount:
                raise ValueError("该日程已处理，请刷新后再试")
            conn.execute("UPDATE note_deadlines SET completed_at = ? WHERE slot_id = ?", (now_str, slot_id))

        cur = conn.execute(
            """
            INSERT INTO outputs (item_id, cycle_id, log_date, domain, summary, hours_spent)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (item_id, cycle_id, today_str, domain, summary, hours_spent),
        )
        row = conn.execute("SELECT * FROM outputs WHERE id = ?", (cur.lastrowid,)).fetchone()
        return dict(row)


def get_cycle_overview() -> dict:
    with get_conn() as conn:
        cycle = get_active_cycle(conn)
        if not cycle:
            return {"cycle": None, "items": [], "allocated_hours": 0.0}

        items = conn.execute(
            """
            SELECT * FROM items
            WHERE cycle_id = ? AND status = 'active'
            ORDER BY
                CASE track_type WHEN 'short_term' THEN 0 WHEN 'long_term' THEN 1 WHEN 'interest' THEN 2 ELSE 3 END,
                CASE cycle_role WHEN 'focus' THEN 0 WHEN 'maintenance' THEN 1 ELSE 2 END,
                id ASC
            """,
            (cycle["id"],),
        ).fetchall()
        allocated_hours = sum(it["estimated_hours"] or 0.0 for it in items if it["cycle_role"] != "paused")
        return {
            "cycle": dict(cycle),
            "items": [dict(it) for it in items],
            "allocated_hours": round(allocated_hours, 2),
            "overloaded": allocated_hours > cycle["capacity_hours"],
        }


def get_backlog_and_ideas() -> dict:
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT items.*, EXISTS (
                SELECT 1 FROM daily_slots WHERE item_id = items.id AND status IN ('planned', 'needs_triage')
            ) AS has_pending_slots
            FROM items
            WHERE status IN ('active', 'dormant')
            ORDER BY
                CASE track_type
                    WHEN 'inbox' THEN 0
                    WHEN 'short_term' THEN 1
                    WHEN 'long_term' THEN 2
                    WHEN 'interest' THEN 3
                    WHEN 'idea' THEN 4
                END,
                id DESC
            """
        ).fetchall()
        return {"items": [dict(r) for r in rows]}


def get_review_summary() -> dict:
    with get_conn() as conn:
        cycle = get_active_cycle(conn)
        outputs = conn.execute(
            "SELECT * FROM outputs ORDER BY log_date DESC, id DESC LIMIT 50"
        ).fetchall()
        domain_hours = conn.execute(
            """
            SELECT domain, ROUND(SUM(hours_spent), 2) AS total_hours, COUNT(*) AS output_count
            FROM outputs
            GROUP BY domain
            ORDER BY total_hours DESC
            """
        ).fetchall()
        estimation_drift = conn.execute(
            """
            SELECT id, title, domain, estimated_hours, actual_hours, defer_count
            FROM items
            WHERE estimated_hours IS NOT NULL AND status = 'active'
            ORDER BY id ASC
            """
        ).fetchall()
        proposals = conn.execute(
            "SELECT * FROM ai_proposals WHERE title != ? ORDER BY id DESC LIMIT 20", (REVIEW_TITLE,)
        ).fetchall()
        return {
            "cycle": dict(cycle) if cycle else None,
            "outputs": [dict(o) for o in outputs],
            "domain_hours": [dict(d) for d in domain_hours],
            "estimation_drift": [dict(e) for e in estimation_drift],
            "proposals": [dict(p) for p in proposals],
        }


def resolve_ai_proposal(proposal_id: int, decision: str) -> dict:
    """原则 3：只有用户明确 accept 后才执行对应变更。"""
    if decision not in ("accepted", "rejected"):
        raise ValueError("decision 必须是 accepted 或 rejected")

    with get_conn() as conn:
        prop = conn.execute("SELECT * FROM ai_proposals WHERE id = ?", (proposal_id,)).fetchone()
        if not prop or prop["title"] == REVIEW_TITLE:
            raise ValueError("提案不存在")
        if prop["status"] != "pending":
            return dict(prop)

        if decision == "accepted":
            payload = json.loads(prop["payload_json"])
            if prop["proposal_type"] == "replan":
                for sid in payload.get("move_to_triage_slot_ids", []):
                    item = conn.execute(
                        "SELECT i.title, i.sub_mode FROM daily_slots s JOIN items i ON i.id = s.item_id WHERE s.id = ?",
                        (sid,),
                    ).fetchone()
                    if item and is_manual_grading(item):
                        continue
                    conn.execute(
                        """
                        UPDATE daily_slots SET status = 'needs_triage' WHERE id = ? AND status = 'planned'
                          AND NOT EXISTS (SELECT 1 FROM note_deadlines WHERE slot_id = daily_slots.id)
                        """,
                        (sid,),
                    )
                rem = payload.get("remaining_hours")
                if rem is not None:
                    today_str = date.today().isoformat()
                    conn.execute(
                        """
                        INSERT INTO daily_capacities (plan_date, available_hours, energy_level)
                        VALUES (?, ?, 'low')
                        ON CONFLICT(plan_date) DO UPDATE SET
                            available_hours = excluded.available_hours, use_default_capacity = 0, energy_level = 'low'
                        """,
                        (today_str, rem),
                    )
            elif prop["proposal_type"] == "horizon_plan":
                target_date = payload.get("plan_date")
                for s in payload.get("slots", []):
                    item = conn.execute("SELECT title, sub_mode FROM items WHERE id = ?", (s["item_id"],)).fetchone()
                    if item and is_manual_grading(item):
                        continue
                    conn.execute(
                        """
                        INSERT INTO daily_slots (plan_date, item_id, slot_type, planned_hours, status, note)
                        SELECT ?, id, ?, ?, 'planned', 'AI 提前预排采纳' FROM items
                        WHERE id = ? AND status = 'active' AND track_type != 'idea'
                        """,
                        (target_date, s["slot_type"], s["planned_hours"], s["item_id"]),
                    )

        conn.execute(
            "UPDATE ai_proposals SET status = ?, resolved_at = datetime('now', 'localtime') WHERE id = ?",
            (decision, proposal_id),
        )
        updated = conn.execute("SELECT * FROM ai_proposals WHERE id = ?", (proposal_id,)).fetchone()
        return dict(updated)
