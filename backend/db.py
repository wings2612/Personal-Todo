import json
import sqlite3
from contextlib import closing, contextmanager
from pathlib import Path
from tempfile import NamedTemporaryFile

from backend.config import DATA_DIR, DB_PATH, SCHEMA_PATH


# Only the retired planner owns these tables. Never infer ownership from a prefix.
RETIRED = (
    "slot_reminders", "note_deadlines", "english_review_reminders",
    "english_review_progress", "math_sessions", "exercise_windows",
    "ai_proposals", "daily_slots", "daily_capacities", "items",
    "cycles", "routine_settings", "planner_settings",
)


def init_db() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(DB_PATH)) as conn:
        tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        upgrade = bool(tables) and "todo_avatar" not in tables
        retired_planner = {"daily_slots", "daily_capacities", "planner_settings"} <= tables
        if upgrade:
            with NamedTemporaryFile(dir=DATA_DIR, suffix=".db", prefix="before-todo-", delete=False) as backup:
                with closing(sqlite3.connect(backup.name)) as snapshot:
                    conn.backup(snapshot)
        with conn:
            sql = "BEGIN IMMEDIATE;\n"
            migrate_background = upgrade and retired_planner and "personal_settings" in tables
            if migrate_background:
                sql += "ALTER TABLE personal_settings RENAME TO old_preferences;\n"
            conn.executescript(sql + SCHEMA_PATH.read_text(encoding="utf-8"))
            if upgrade:
                if retired_planner:
                    # Preserve independent output records without links to deleted schedules.
                    if "outputs" in tables:
                        conn.execute("""CREATE TABLE detached_outputs AS
                            SELECT id, log_date, domain, summary, hours_spent, created_at FROM outputs""")
                        conn.execute("DROP TABLE outputs")
                        conn.execute("""CREATE TABLE outputs (
                            id INTEGER PRIMARY KEY, log_date TEXT, domain TEXT, summary TEXT,
                            hours_spent REAL, created_at TEXT)""")
                        conn.execute("INSERT INTO outputs SELECT * FROM detached_outputs")
                        conn.execute("DROP TABLE detached_outputs")
                    for name in RETIRED:
                        conn.execute(f"DROP TABLE IF EXISTS {name}")
                    if migrate_background:
                        conn.execute("""INSERT OR REPLACE INTO personal_settings
                            (id, background_mime, background_data, background_opacity, background_fit)
                            SELECT id, background_mime, background_data, background_opacity, background_fit
                            FROM old_preferences WHERE id=1""")
                        conn.execute("DROP TABLE old_preferences")
                    if conn.execute("PRAGMA foreign_key_check").fetchone():
                        raise ValueError("数据库升级失败，已回滚")

                row = conn.execute("SELECT payload FROM todo_workspace WHERE id=1").fetchone()
                state = json.loads(row[0])
                state.pop("pet", None)
                state.pop("petIndex", None)
                conn.execute("UPDATE todo_workspace SET payload=? WHERE id=1",
                             (json.dumps(state, ensure_ascii=False),))
        # A successful cleanup leaves no extra copy of the retired planner.
        if upgrade and retired_planner:
            Path(backup.name).unlink()


@contextmanager
def get_conn():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
