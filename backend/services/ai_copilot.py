import json
from datetime import date
from backend.db import get_conn
from backend.services.planner_service import _build_day_summary, is_manual_grading, routine_matches
from backend.services.planning_notes import prioritize_by_notes, read_planning_notes
from backend.services.personal_skill import active_profile


def _note_context(conn, day, hours):
    return {
        "date": day["plan_date"], "weekday": day["weekday_label"], "remaining_hours": hours,
        "going_out": day["is_going_out"], "outing_note": day["outing_note"],
        "day_note": day["unexpected_tasks"],
        "profile": active_profile(conn),
    }


def generate_replan_proposal(remaining_hours: float, reason: str = "今日被临时事项打断") -> dict:
    """
    原则 3 & 4：AI 仅分析并生成调整草案，绝不擅自改动今日计划。
    优先保留：短期重点(short_term) 与 每日英语轻触(daily_touch)，建议移出超出剩余容量的项目。
    """
    today_str = date.today().isoformat()
    with get_conn() as conn:
        day = _build_day_summary(conn, date.today(), 0)
        rows = conn.execute(
            """
            SELECT ds.id AS slot_id, ds.planned_hours, ds.slot_type,
                   i.id AS item_id, i.title, i.domain, i.track_type, i.sub_mode, i.deadline, i.notes, n.due_time
            FROM daily_slots ds
            JOIN items i ON ds.item_id = i.id
            LEFT JOIN note_deadlines n ON n.slot_id = ds.id
            WHERE ds.plan_date = ? AND ds.status = 'planned'
            ORDER BY
                CASE WHEN i.track_type = 'short_term' THEN 0
                     WHEN i.sub_mode = 'daily_touch' THEN 1
                     WHEN i.track_type = 'long_term' THEN 2
                     ELSE 3 END,
                COALESCE(i.deadline, '9999-12-31') ASC
            """,
            (today_str,),
        ).fetchall()

        kept = []
        moved = []
        reserved_hours = sum(r["remaining_hours"] for r in day["routines"])
        reserved_hours += day["english_minutes"] / 60
        reserved_hours += day["math_hours"]
        used = reserved_hours
        routine_slots = {
            row["slot_id"] for row in rows for routine in day["routines"]
            if routine["status"] == "scheduled" and routine_matches(row, routine["activities"])
        }
        manual_slots = {row["slot_id"] for row in rows if is_manual_grading(row)}
        for r in rows:
            if r["slot_id"] in manual_slots:
                used += r["planned_hours"]
            elif r["slot_id"] in routine_slots or r["due_time"]:
                kept.append({"slot_id": r["slot_id"], "title": r["title"], "hours": r["planned_hours"]})
                used += r["planned_hours"]
        flexible = [r for r in rows if r["slot_id"] not in (routine_slots | manual_slots) and not r["due_time"]]
        advice = read_planning_notes(flexible, _note_context(conn, day, max(0, remaining_hours - used)))
        for r in prioritize_by_notes(flexible, advice):
            decision = advice.get(r["item_id"], {}).get("decision")
            if decision != "defer" and used + r["planned_hours"] <= remaining_hours:
                kept.append({"slot_id": r["slot_id"], "title": r["title"], "hours": r["planned_hours"]})
                used += r["planned_hours"]
            else:
                moved.append({"slot_id": r["slot_id"], "title": r["title"], "hours": r["planned_hours"]})

        payload = {
            "remaining_hours": remaining_hours,
            "keep_slot_ids": [x["slot_id"] for x in kept],
            "move_to_triage_slot_ids": [x["slot_id"] for x in moved],
            "kept_titles": [x["title"] for x in kept],
            "moved_titles": [x["title"] for x in moved],
            "note_advice": list(advice.values()),
        }
        rationale = (
            f"原因：{reason}。基于剩余 {remaining_hours:.1f}h 真实容量，"
            f"建议保留 {len(kept)} 项高优/低摩擦任务，将 {len(moved)} 项移出今日进入分诊区待重新评估。"
        )
        cur = conn.execute(
            """
            INSERT INTO ai_proposals (proposal_type, title, rationale, payload_json, status)
            VALUES ('replan', ?, ?, ?, 'pending')
            """,
            (f"今日弹性重排建议（剩余 {remaining_hours:.1f}h）", rationale, json.dumps(payload, ensure_ascii=False)),
        )
        proposal = conn.execute("SELECT * FROM ai_proposals WHERE id = ?", (cur.lastrowid,)).fetchone()
        return dict(proposal)


def generate_horizon_proposal(plan_date: str) -> dict:
    """
    提前 2-3 天预排提案（原则 3 & 7）：
    结合用户填写的是否出门、突发任务与剩余可用时间，从当前周期主攻任务中挑选适配组合，生成草案供确认。
    """
    target = date.fromisoformat(plan_date)
    with get_conn() as conn:
        day = _build_day_summary(conn, target, (target - date.today()).days)
        available_hours = day["available_hours"]
        is_going_out = day["is_going_out"]
        outing_note = day["outing_note"]
        already_planned = day["planned_hours"]
        existing_item_ids = {s["item_id"] for s in day["slots"]}
        remaining = max(0.0, available_hours - already_planned)

        candidates = conn.execute(
            """
            SELECT items.*, id AS item_id FROM items
            WHERE status = 'active' AND track_type IN ('short_term', 'long_term', 'interest')
              AND (cycle_role IS NULL OR cycle_role != 'paused')
            ORDER BY
                CASE WHEN sub_mode = 'daily_touch' THEN 0
                     WHEN track_type = 'short_term' AND cycle_role = 'focus' THEN 1
                     WHEN track_type = 'long_term' AND cycle_role = 'focus' THEN 2
                     WHEN track_type = 'short_term' THEN 3
                     ELSE 4 END,
                COALESCE(deadline, '9999-12-31') ASC
            """
        ).fetchall()

        suggested_slots = []
        used = 0.0
        eligible = [item for item in candidates if item["id"] not in existing_item_ids and not is_manual_grading(item)]
        advice = read_planning_notes(eligible, _note_context(conn, day, remaining))
        reserved = [routine for routine in day["routines"] if routine["remaining_hours"]]
        for item in prioritize_by_notes(eligible, advice):
            note = advice.get(item["id"], {})
            if note.get("decision") == "defer":
                continue
            default_chunk = 0.3 if item["sub_mode"] == "daily_touch" else (1.5 if available_hours >= 3.5 else 1.0)
            chunk = note.get("hours") or default_chunk
            covered = next((routine for routine in reserved if routine_matches(item, routine["activities"])), None)
            extra = max(0, chunk - (covered["remaining_hours"] if covered else 0))
            if round(used + extra, 4) <= round(remaining, 4) and len(suggested_slots) < 3:
                suggested_slots.append(
                    {
                        "item_id": item["id"],
                        "title": item["title"],
                        "slot_type": "touch" if item["sub_mode"] == "daily_touch" else ("vitality" if item["track_type"] == "interest" else "main"),
                        "planned_hours": chunk,
                    }
                )
                used += extra
                if covered:
                    reserved.remove(covered)

        out_desc = f"外出安排：{outing_note or '需出门'}；" if is_going_out else "不出门（完整专注块）；"
        rationale = (
            f"{plan_date}（{out_desc}可用 {available_hours:.1f}h，已占用 {already_planned:.1f}h，剩余 {remaining:.1f}h）。"
            f"建议预排 {len(suggested_slots)} 项任务（净增加 {used:.1f}h）："
            + ("、".join(s["title"] for s in suggested_slots) if suggested_slots else "没有适合当前容量和条件的事项。")
        )
        payload = {"plan_date": plan_date, "slots": suggested_slots, "note_advice": list(advice.values())}
        cur = conn.execute(
            """
            INSERT INTO ai_proposals (proposal_type, title, rationale, payload_json, status)
            VALUES ('horizon_plan', ?, ?, ?, 'pending')
            """,
            (f"{plan_date} 预排草案", rationale, json.dumps(payload, ensure_ascii=False)),
        )
        proposal = conn.execute("SELECT * FROM ai_proposals WHERE id = ?", (cur.lastrowid,)).fetchone()
        return dict(proposal)


def generate_cycle_review_proposal(cycle_id: int) -> dict:
    """原则 8：基于真实产出与预估偏差生成周期复盘建议（仅草案，供用户确认/补充）。"""
    with get_conn() as conn:
        cycle = conn.execute("SELECT * FROM cycles WHERE id = ?", (cycle_id,)).fetchone()
        outputs = conn.execute(
            "SELECT * FROM outputs WHERE cycle_id = ? ORDER BY log_date DESC", (cycle_id,)
        ).fetchall()
        stalled = conn.execute(
            """
            SELECT id, title, domain, track_type, defer_count
            FROM items
            WHERE status = 'active' AND (defer_count >= 2 OR last_touched_at IS NULL)
            """
        ).fetchall()

        total_hours = sum(o["hours_spent"] for o in outputs)
        stalled_titles = [s["title"] for s in stalled[:5]]
        rationale = (
            f"周期「{cycle['name']}」共记录 {len(outputs)} 项实际产出，累计投入 {total_hours:.1f}h。"
            f"检测到 {len(stalled)} 项持续搁置或多次推迟的任务，建议下周期评估是否缩小或暂缓。"
        )
        payload = {
            "cycle_id": cycle_id,
            "outputs_count": len(outputs),
            "total_hours": total_hours,
            "stalled_items": stalled_titles,
        }
        cur = conn.execute(
            """
            INSERT INTO ai_proposals (proposal_type, title, rationale, payload_json, status)
            VALUES ('review', ?, ?, ?, 'pending')
            """,
            ("两周周期复盘摘要草案", rationale, json.dumps(payload, ensure_ascii=False)),
        )
        proposal = conn.execute("SELECT * FROM ai_proposals WHERE id = ?", (cur.lastrowid,)).fetchone()
        return dict(proposal)
