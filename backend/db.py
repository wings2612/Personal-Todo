import sqlite3
from contextlib import contextmanager
from backend.config import DATA_DIR, DB_PATH, SCHEMA_PATH


def _migrate_existing_db(conn: sqlite3.Connection) -> None:
    """安全迁移已有数据库，确保新字段与新约束向后兼容。"""
    cols = {row[1] for row in conn.execute("PRAGMA table_info(daily_capacities)").fetchall()}
    migrations = {
        "is_going_out": "ALTER TABLE daily_capacities ADD COLUMN is_going_out INTEGER NOT NULL DEFAULT 0",
        "outing_note": "ALTER TABLE daily_capacities ADD COLUMN outing_note TEXT DEFAULT ''",
        "unexpected_tasks": "ALTER TABLE daily_capacities ADD COLUMN unexpected_tasks TEXT DEFAULT ''",
        "confirmed_ahead": "ALTER TABLE daily_capacities ADD COLUMN confirmed_ahead INTEGER NOT NULL DEFAULT 0",
        "updated_at": "ALTER TABLE daily_capacities ADD COLUMN updated_at TEXT DEFAULT ''",
        "use_default_capacity": "ALTER TABLE daily_capacities ADD COLUMN use_default_capacity INTEGER NOT NULL DEFAULT 0 CHECK (use_default_capacity IN (0, 1))",
    }
    for col, sql in migrations.items():
        if col not in cols:
            conn.execute(sql)
    item_columns = {row[1] for row in conn.execute("PRAGMA table_info(items)")}
    if "notes" not in item_columns:
        conn.execute("ALTER TABLE items ADD COLUMN notes TEXT NOT NULL DEFAULT ''")
    personal_columns = {row[1] for row in conn.execute("PRAGMA table_info(personal_settings)")}
    if "layout" not in personal_columns:
        conn.execute("ALTER TABLE personal_settings ADD COLUMN layout TEXT NOT NULL DEFAULT 'classic' CHECK (layout IN ('classic', 'desktop'))")
    settings_columns = {row[1] for row in conn.execute("PRAGMA table_info(planner_settings)")}
    if "english_profile" not in settings_columns:
        conn.execute("ALTER TABLE planner_settings ADD COLUMN english_profile TEXT NOT NULL DEFAULT ''")

    # 若旧 ai_proposals 表缺少 'horizon_plan' 类型约束，重建迁移
    row = conn.execute(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name='ai_proposals'"
    ).fetchone()
    if row and "horizon_plan" not in (row[0] or ""):
        conn.executescript(
            """
            PRAGMA foreign_keys = OFF;
            CREATE TABLE ai_proposals_new (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                proposal_type TEXT NOT NULL CHECK (proposal_type IN ('cycle_plan', 'replan', 'breakdown', 'review', 'horizon_plan')),
                title TEXT NOT NULL,
                rationale TEXT NOT NULL,
                payload_json TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
                created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
                resolved_at TEXT DEFAULT NULL
            );
            INSERT INTO ai_proposals_new SELECT * FROM ai_proposals;
            DROP TABLE ai_proposals;
            ALTER TABLE ai_proposals_new RENAME TO ai_proposals;
            PRAGMA foreign_keys = ON;
            """
        )


def init_db() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(DB_PATH) as conn:
        # Snapshot pre-Todo databases before the first schema update.
        if conn.execute("SELECT 1 FROM sqlite_master WHERE type='table'").fetchone() and not conn.execute(
            "SELECT 1 FROM sqlite_master WHERE name='todo_workspace'"
        ).fetchone():
            from tempfile import NamedTemporaryFile
            from contextlib import closing
            with NamedTemporaryFile(dir=DATA_DIR, suffix=".db", prefix="before-todo-", delete=False) as backup:
                with closing(sqlite3.connect(backup.name)) as snapshot:
                    conn.backup(snapshot)
        schema_sql = SCHEMA_PATH.read_text(encoding="utf-8")
        conn.executescript(schema_sql)
        _migrate_existing_db(conn)
        conn.commit()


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
