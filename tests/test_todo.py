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
