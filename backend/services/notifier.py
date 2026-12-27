import subprocess
import sys
from datetime import datetime, timedelta
from time import sleep

from backend.db import get_conn

ENGLISH_REVIEW_REMINDER_TIME = "16:00"


def send_macos_notification(title: str, message: str, subtitle: str = "Personal Rhythm") -> bool:
    """使用 macOS 原生 osascript 发送本地提醒通知，无需额外依赖。"""
    if sys.platform != "darwin":
        return False

    script = """on run argv
    display notification (item 2 of argv) with title (item 1 of argv) subtitle (item 3 of argv)
end run"""
    try:
        subprocess.run(
            ["/usr/bin/osascript", "-", title, message, subtitle], input=script,
            text=True, check=True, capture_output=True, timeout=5,
        )
        return True
    except Exception:
        return False


def send_due_reminders(now=None, send=send_macos_notification):
    now = now or datetime.now()
    day = now.date().isoformat()
    minute = now.strftime("%H:%M")
    if minute == ENGLISH_REVIEW_REMINDER_TIME:
        _send_english_review_reminder(day, send)
    _send_note_deadlines(now, send)
    with get_conn() as conn:
        due = conn.execute(
            """
            SELECT r.slot_id, r.start_time, i.title
            FROM slot_reminders r JOIN daily_slots s ON s.id = r.slot_id
            JOIN items i ON i.id = s.item_id
            WHERE s.plan_date = ? AND r.start_time = ? AND r.notified_at IS NULL
              AND s.status = 'planned' AND i.status != 'archived'
            """,
            (day, minute),
        ).fetchall()
    for reminder in due:
        stamp = now.isoformat()
        with get_conn() as conn:
            claimed = conn.execute(
                """
                UPDATE slot_reminders SET notified_at = ?
                WHERE slot_id = ? AND notified_at IS NULL
                  AND EXISTS (SELECT 1 FROM daily_slots WHERE id = slot_reminders.slot_id AND status = 'planned')
                """,
                (stamp, reminder["slot_id"]),
            ).rowcount
        if claimed and not send(
            "Personal Rhythm · 任务提醒",
            f"{reminder['title']} · 现在开始，已预留 40 分钟。",
            reminder["start_time"],
        ):
            with get_conn() as conn:
                conn.execute(
                    "UPDATE slot_reminders SET notified_at = NULL WHERE slot_id = ? AND notified_at = ?",
                    (reminder["slot_id"], stamp),
                )


def _send_english_review_reminder(day, send):
    with get_conn() as conn:
        claimed = conn.execute(
            """
            INSERT OR IGNORE INTO english_review_reminders (review_date)
            SELECT ? WHERE NOT EXISTS (
                SELECT 1 FROM english_logs WHERE log_date = ? AND activity = 'review'
            )
            """,
            (day, day),
        ).rowcount
    if claimed and not send(
        "Personal Rhythm · 每日英语复盘",
        "打开「每日英语」开始问答复盘，看看今天记住了什么。",
        ENGLISH_REVIEW_REMINDER_TIME,
    ):
        with get_conn() as conn:
            conn.execute("DELETE FROM english_review_reminders WHERE review_date = ?", (day,))


def _send_note_deadlines(now, send):
    today = now.date().isoformat()
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT n.*, i.title FROM note_deadlines n
            JOIN daily_slots s ON s.id = n.slot_id JOIN items i ON i.id = s.item_id
            WHERE s.plan_date = ? AND s.status = 'planned' AND i.status != 'archived' AND n.due_time > ?
            """,
            (today, now.strftime("%H:%M")),
        ).fetchall()
    for task in rows:
        deadline = datetime.strptime(f"{today} {task['due_time']}", "%Y-%m-%d %H:%M")
        remaining = deadline - now
        if remaining <= timedelta(minutes=5):
            column = "last_notice"
        elif remaining <= timedelta(minutes=30):
            column = "first_notice"
        else:
            continue
        if task[column]:
            continue
        stamp = now.isoformat()
        with get_conn() as conn:
            claimed = conn.execute(
                f"""
                UPDATE note_deadlines SET {column} = ?
                WHERE slot_id = ? AND due_time = ? AND {column} IS NULL
                  AND EXISTS (SELECT 1 FROM daily_slots WHERE id = note_deadlines.slot_id AND status = 'planned')
                """,
                (stamp, task["slot_id"], task["due_time"]),
            ).rowcount
        if claimed and not send(
            "Personal Rhythm · 截止提醒",
            f"{task['title']} · 请在 {task['due_time']} 前完成。",
            "还剩不到 5 分钟" if column == "last_notice" else "还剩不到 30 分钟",
        ):
            with get_conn() as conn:
                conn.execute(
                    f"UPDATE note_deadlines SET {column} = NULL WHERE slot_id = ? AND {column} = ?",
                    (task["slot_id"], stamp),
                )


def run_reminders():
    if sys.platform != "darwin":
        return
    while True:
        try:
            send_due_reminders()
        except Exception as error:
            print(f"Reminder check failed: {error}", file=sys.stderr)
        sleep(10)
