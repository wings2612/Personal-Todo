"""Private HTTP server owned by the macOS application."""

import fcntl
import os
import secrets
import shutil
import sqlite3
import sys
from contextlib import closing
from http.cookies import CookieError, SimpleCookie
from http.server import ThreadingHTTPServer
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import Thread

from backend.app import PlannerHandler
from backend.config import DATA_DIR, DB_PATH, SERVER_HOST
from backend.db import init_db
from backend.seed import seed_if_empty
from backend.services.notifier import run_reminders


def import_legacy_database(source: Path) -> None:
    if DB_PATH.exists():
        return
    backup = DATA_DIR / "planner-before-desktop.db"
    if not backup.exists() and not source.is_file():
        return

    if not backup.exists():
        with NamedTemporaryFile(dir=DATA_DIR) as staging:
            with closing(sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True)) as old:
                with closing(sqlite3.connect(staging.name)) as snapshot:
                    old.backup(snapshot)
            os.link(staging.name, backup)

    with NamedTemporaryFile(dir=DATA_DIR) as staging:
        shutil.copyfile(backup, staging.name)
        os.link(staging.name, DB_PATH)


class DesktopHandler(PlannerHandler):
    timeout = 10

    def log_message(self, format, *args):
        # The initial URL contains a per-launch sign-in token.
        pass

    @property
    def host(self):
        return f"{SERVER_HOST}:{self.server.server_port}"

    def authorized(self):
        try:
            cookie = SimpleCookie(self.headers.get("Cookie", "")).get("rhythm_session")
        except CookieError:
            return False
        return cookie is not None and secrets.compare_digest(
            cookie.value.encode(), self.server.token.encode()
        )

    def do_GET(self):
        if self.headers.get("Host") != self.host:
            self.send_error(403)
        elif self.path == f"/__desktop/{self.server.token}":
            self.send_response(303)
            self.send_header("Location", "/")
            self.send_header("Set-Cookie", f"rhythm_session={self.server.token}; Path=/; HttpOnly; SameSite=Strict")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
        elif self.authorized():
            super().do_GET()
        else:
            self.send_error(403)

    def do_POST(self):
        if (
            self.headers.get("Host") != self.host
            or self.headers.get("Origin") != f"http://{self.host}"
            or self.headers.get_content_type() != "application/json"
            or not self.authorized()
        ):
            self._send_json({"error": "请求未授权"}, 403)
            return
        super().do_POST()


def stop_when_app_exits(server):
    sys.stdin.buffer.read(1)
    server.shutdown()


def main():
    DATA_DIR.mkdir(mode=0o700, parents=True, exist_ok=True)
    with (DATA_DIR / ".desktop.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise RuntimeError("此数据目录已由另一个 Personal Rhythm 窗口使用。") from None

        import_legacy_database(Path(sys.argv[1]))
        init_db()
        seed_if_empty()
        with ThreadingHTTPServer((SERVER_HOST, 0), DesktopHandler) as server:
            server.daemon_threads = False
            server.token = secrets.token_hex(32)
            Thread(target=stop_when_app_exits, args=(server,), daemon=True).start()
            Thread(target=run_reminders, daemon=True).start()
            print(f"http://{SERVER_HOST}:{server.server_port}/__desktop/{server.token}", flush=True)
            server.serve_forever()


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print("ERROR " + str(error).replace("\n", " "), flush=True)
        sys.exit(1)
