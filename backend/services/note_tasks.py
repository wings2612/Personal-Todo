import re
import unicodedata
from datetime import datetime


_NUMBER = r"(?:\d{1,2}|[零〇一二两三四五六七八九十]{1,3})"
_CLOCK = rf"(?:(?:凌晨|早上|上午|中午|下午|晚上)?\s*\d{{1,2}}:\d{{2}}|(?:凌晨|早上|上午|中午|下午|晚上)?\s*{_NUMBER}(?:点|时)\s*(?:半|{_NUMBER}\s*分?)?|中午|午|今天|当天)"
_DEADLINE = re.compile(rf"(?P<before>{_CLOCK})\s*(?:之前|以前|前)|(?:最晚|不晚于|截止(?:到|时间)?[:：]?)\s*(?P<end>{_CLOCK})")
_ACTION = re.compile(
    r"联系|发(?:个|一条|一封)?(?:消息|邮件|微信|短信)|(?:给|向).{1,20}(?:发|提交|回复|汇报)|"
    r"回复|打电话|约见|找.{0,20}(?:导师|老师)|(?:去学校)?见(?:导师|老师)|"
    r"提交|交给|交(?:表|作业|材料|报告)|办理|预约|确认|发送|缴费|取件|取(?:材料|快递)|"
    r"准备|打印|填写|补交|上传|完成|购买|去(?:银行|医院|学校|办公室)"
)
_UNCERTAIN = re.compile(r"暂不|不需要|不用|不必|不要|不打算|可能(?:会|要)?|也许|待定|看情况|如果|不是")
_VALUES = dict(zip("零一二三四五六七八九", range(10)), 〇=0, 两=2)


def _number(raw):
    if raw.isdecimal():
        return int(raw)
    if "十" in raw:
        tens, units = raw.split("十", 1)
        return 10 * (_VALUES[tens] if tens else 1) + (_VALUES[units] if units else 0)
    return int("".join(str(_VALUES[char]) for char in raw))


def _read_clock(value):
    value = re.sub(r"\s+", "", value)
    if value in {"中午", "午"}:
        return "12:00"
    if value in {"当天", "今天"}:
        return "23:59"
    match = re.fullmatch(rf"(凌晨|早上|上午|中午|下午|晚上)?({_NUMBER})(?:[:点时](半|{_NUMBER})?分?)", value)
    if not match:
        return None
    period, hour, minute = match.groups()
    try:
        hour = _number(hour)
        minute = 30 if minute == "半" else _number(minute) if minute else 0
    except (KeyError, ValueError):
        return None
    if period in {"下午", "晚上"} and 1 <= hour < 12:
        hour += 12
    elif period == "凌晨" and hour == 12:
        hour = 0
    elif period == "中午" and hour in (1, 2):
        hour += 12
    if not 0 <= hour < 24 or not 0 <= minute < 60:
        return None
    return f"{hour:02d}:{minute:02d}"


def suggest_note_tasks(*notes):
    suggestions = []
    seen = set()
    for note in notes:
        if not isinstance(note, str):
            continue
        text = unicodedata.normalize("NFKC", note[:4000])
        for part in re.split(r"[\n;；。!！?？]+", text):
            if not _ACTION.search(part) or _UNCERTAIN.search(part):
                continue
            match = _DEADLINE.search(part)
            due = _read_clock(match.group("before") or match.group("end")) if match else None
            title = part if not match or not due else part[:match.start()] + part[match.end():]
            title = re.sub(r"^[\s、,:：—\-\d.]+|(?:就可以了?|即可)[\s,，]*$", "", title).strip(" ,，:：")
            if not title or title.casefold() in seen:
                continue
            seen.add(title.casefold())
            contact = re.search(r"联系|导师|发.*(?:消息|邮件|微信)|回复|打电话", title)
            suggestions.append({"title": title[:160], "due_time": due or ("12:00" if contact else "18:00"), "minutes": 15})
    return suggestions[:12]


def save_note_tasks(conn, plan_date, rows, removed, cycle_id):
    if not isinstance(rows, list) or len(rows) > 25 or not isinstance(removed, list):
        raise ValueError("备注待办格式有误，或超过 25 条")
    for slot_id in removed:
        match = conn.execute(
            """
            SELECT s.item_id FROM daily_slots s JOIN note_deadlines n ON n.slot_id = s.id
            WHERE s.id = ? AND s.plan_date = ? AND s.status = 'planned'
            """,
            (slot_id, plan_date),
        ).fetchone()
        if match:
            conn.execute("UPDATE daily_slots SET status = 'dropped' WHERE id = ?", (slot_id,))
            conn.execute("UPDATE items SET status = 'archived' WHERE id = ?", (match["item_id"],))

    for task in rows:
        if not isinstance(task, dict):
            raise ValueError("备注待办格式有误")
        raw_title = task.get("title")
        title = raw_title.strip() if isinstance(raw_title, str) else ""
        if not title or len(title) > 160:
            raise ValueError("请填写备注待办标题，最多 160 字")
        try:
            raw = task.get("due_time", "")
            due = datetime.strptime(raw, "%H:%M").strftime("%H:%M")
            minutes = int(task.get("minutes", 15))
        except (TypeError, ValueError):
            raise ValueError("请为备注待办填写截止时间和预估分钟数") from None
        if not 1 <= minutes <= 180:
            raise ValueError("预估耗时应在 1–180 分钟之间")
        source = task.get("originalTitle")
        source = source.strip()[:160] if isinstance(source, str) else title
        slot_id = task.get("id")
        if slot_id is None:
            duplicate = conn.execute(
                """
                SELECT s.id FROM daily_slots s JOIN items i ON i.id = s.item_id
                JOIN note_deadlines n ON s.id = n.slot_id
                WHERE s.plan_date = ? AND (i.title = ? OR s.note = ?) AND s.status IN ('planned', 'done')
                """,
                (plan_date, title, source),
            ).fetchone()
            if duplicate:
                continue
            inserted = conn.execute(
                """
                INSERT INTO items (title, domain, track_type, cycle_id, deadline, estimated_hours)
                VALUES (?, '备注待办', 'short_term', ?, ?, ?)
                """,
                (title, cycle_id, plan_date, minutes / 60),
            )
            slot = conn.execute(
                """
                INSERT INTO daily_slots (plan_date, item_id, slot_type, planned_hours, note)
                VALUES (?, ?, 'errand', ?, ?)
                """,
                (plan_date, inserted.lastrowid, minutes / 60, source),
            )
            conn.execute("INSERT INTO note_deadlines (slot_id, due_time) VALUES (?, ?)", (slot.lastrowid, due))
        else:
            existing = conn.execute(
                """
                SELECT s.item_id, n.due_time FROM daily_slots s JOIN note_deadlines n ON n.slot_id = s.id
                WHERE s.id = ? AND s.plan_date = ? AND s.status = 'planned'
                """,
                (slot_id, plan_date),
            ).fetchone()
            if not existing:
                continue
            conn.execute("UPDATE items SET title = ?, estimated_hours = ? WHERE id = ?", (title, minutes / 60, existing["item_id"]))
            conn.execute("UPDATE daily_slots SET planned_hours = ? WHERE id = ?", (minutes / 60, slot_id))
            if due != existing["due_time"]:
                conn.execute(
                    "UPDATE note_deadlines SET due_time = ?, first_notice = NULL, last_notice = NULL WHERE slot_id = ?",
                    (due, slot_id),
                )
