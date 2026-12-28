import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from backend import db
from backend.services.adjustment import parse


class TodoTest(unittest.TestCase):
    def test_local_adjustment(self):
        for text in ("下午两点到五点外出，晚上正常训练", "今天 14 点到 17 点外出，晚训保留"):
            self.assertEqual(parse(text), dict(start=840, end=1020, title="外出", tomorrow=False, training=True))

    def test_upgrade_backup(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            path = root / "planner.db"
            with sqlite3.connect(path) as conn:
                conn.executescript("""
                    CREATE TABLE history(note TEXT);
                    INSERT INTO history VALUES ('old');
                """)
            conn.close()
            with patch.multiple(db, DATA_DIR=root, DB_PATH=path):
                db.init_db()
                db.init_db()
                with db.get_conn() as conn:
                    self.assertEqual(conn.execute("SELECT note FROM history").fetchone()[0], "old")
                    self.assertEqual(conn.execute("SELECT revision FROM todo_workspace").fetchone()[0], 0)
            backup, = root.glob("before-todo-*.db")
            with sqlite3.connect(backup) as conn:
                self.assertEqual(conn.execute("SELECT note FROM history").fetchone()[0], "old")
                self.assertIsNone(conn.execute("SELECT name FROM sqlite_master WHERE name='todo_workspace'").fetchone())
            conn.close()

    def test_retired_schedule_cleanup_preserves_todo(self):
        import json
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            path = root / "planner.db"
            state = {"plans": {"2026-06-10": []}, "tasks": [{"title": "保留"}], "avatarIndex": 2}
            with sqlite3.connect(path) as conn:
                conn.executescript("""
                    CREATE TABLE daily_slots(id INTEGER);
                    CREATE TABLE daily_capacities(id INTEGER);
                    CREATE TABLE planner_settings(id INTEGER);
                    CREATE TABLE personal_settings(id,background_mime,background_data,background_opacity,background_fit);
                    INSERT INTO personal_settings VALUES(1,'image/png',X'CAFE',75,'cover');
                    CREATE TABLE todo_workspace(id INTEGER PRIMARY KEY,revision INTEGER,payload TEXT);
                """)
                conn.execute("INSERT INTO todo_workspace VALUES(1,7,?)",
                             (json.dumps(dict(state, pet=True, petIndex=3)),))
            conn.close()
            with patch.multiple(db, DATA_DIR=root, DB_PATH=path):
                db.init_db()
                db.init_db()
                with db.get_conn() as conn:
                    self.assertEqual(json.loads(conn.execute("SELECT payload FROM todo_workspace").fetchone()[0]), state)
                    self.assertEqual(conn.execute("SELECT background_data FROM personal_settings").fetchone()[0], b'\xca\xfe')
                    tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master")}
                    self.assertFalse(tables.intersection(db.RETIRED))
            self.assertFalse(list(root.glob("before-todo-*.db")))

    def test_avatar_decode_limit(self):
        import base64
        from backend.services.personal_skill import AVATAR_LIMIT, decode_image
        self.assertEqual(AVATAR_LIMIT, 20 * 1024 * 1024)
        raw = b"GIF89a" + bytes(42)
        def image(data):
            return "data:image/gif;base64," + base64.b64encode(data).decode()
        self.assertEqual(decode_image(image(raw), len(raw)), ("image/gif", raw))
        with self.assertRaises(ValueError):
            decode_image(image(raw + b"x"), len(raw))
        with self.assertRaises(ValueError):
            decode_image(image(b"bad image"), AVATAR_LIMIT)
