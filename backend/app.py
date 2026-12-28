import json
import re
import mimetypes
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

BASE_DIR = Path(__file__).resolve().parent.parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from backend.config import FRONTEND_DIR, SERVER_HOST, SERVER_PORT
from backend.db import get_conn, init_db
from backend.services.personal_skill import AVATAR_LIMIT, decode_image, personal_settings, background_image, save_personal_settings
from backend.services.adjustment import parse as parse_adjustment


class PlannerHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        sys.stderr.write(f"[HTTP] {self.address_string()} - {format % args}\n")

    def _send_json(self, data: dict, status: int = 200):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self, path: str) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        # The original avatar is sent only on upload, encoded as a data URL.
        limit = (40 if path == "/api/todo" else 12) * 1024 * 1024
        if not 0 <= length <= limit:
            raise ValueError("请求内容太大")
        if length == 0:
            return {}
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def _serve_static(self, rel_path: str):
        clean = "index.html" if rel_path in ("", "/") else rel_path.lstrip("/")
        target = (FRONTEND_DIR / clean).resolve()
        if not target.is_relative_to(FRONTEND_DIR.resolve()) or not target.is_file():
            self.send_error(404, "File not found")
            return
        mime, _ = mimetypes.guess_type(str(target))
        content = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", f"{mime or 'application/octet-stream'}; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path
        try:
            if re.fullmatch(r"/api/todo/wallpaper/[0-9]+", path):
                with get_conn() as conn:
                    image = conn.execute("SELECT mime,data FROM todo_wallpapers WHERE id=?",
                                         (int(path.rsplit("/", 1)[1]),)).fetchone()
                if image is None:
                    self.send_error(404)
                    return
                self.send_response(200)
                self.send_header("Content-Type", image["mime"])
                self.send_header("Content-Length", str(len(image["data"])))
                self.send_header("X-Content-Type-Options", "nosniff")
                self.end_headers()
                self.wfile.write(image["data"])
            elif path == "/api/todo":
                with get_conn() as conn:
                    row = conn.execute("SELECT revision, payload FROM todo_workspace").fetchone()
                    personal = personal_settings(conn)
                    self._send_json({"revision": row["revision"], "state": json.loads(row["payload"]),
                                     "background": {k: v for k, v in personal.items() if "background" in k}})
            elif path in ("/api/background", "/api/todo/avatar"):
                with get_conn() as conn:
                    if path == "/api/todo/avatar":
                        image = conn.execute("SELECT mime,data FROM todo_avatar WHERE id=1").fetchone()
                        mime, data = image or (None, None)
                    else:
                        mime, data = background_image(conn)
                if data is None:
                    self.send_error(404)
                else:
                    self.send_response(200)
                    self.send_header("Content-Type", mime)
                    self.send_header("Content-Length", str(len(data)))
                    self.send_header("Cache-Control", "no-store")
                    self.send_header("X-Content-Type-Options", "nosniff")
                    self.end_headers()
                    self.wfile.write(data)
            elif not path.startswith("/api/"):
                self._serve_static(path)
            else:
                self._send_json({"error": "Not found"}, 404)
        except Exception as exc:
            self._send_json({"error": str(exc)}, 500)

    def do_POST(self):
        parsed = urlparse(self.path)
        path = parsed.path
        try:
            body = self._read_json(path)
            if path == "/api/todo/wallpaper" and self.headers.get_content_type() == "application/json":
                with get_conn() as conn:
                    image_id = conn.execute("INSERT INTO todo_wallpapers(mime,data) VALUES (?,?)",
                                            decode_image(body["image"])).lastrowid
                self._send_json({"id": image_id})
                return
            if path == "/api/todo/adjust" and self.headers.get_content_type() == "application/json":
                self._send_json(parse_adjustment(body["text"]))
                return
            if path == "/api/todo":
                if self.headers.get_content_type() != "application/json" or not isinstance(body.get("state"), dict):
                    raise ValueError("无效的数据格式")
                with get_conn() as conn:
                    changed = conn.execute(
                        "UPDATE todo_workspace SET revision=revision+1,payload=? WHERE revision=?",
                        (json.dumps(body["state"], ensure_ascii=False), body.get("revision")))
                    if not changed.rowcount:
                        raise ValueError("其他窗口已更新，请刷新后重试")
                    if "avatar" in body:
                        if body["avatar"] is None:
                            conn.execute("DELETE FROM todo_avatar")
                        else:
                            conn.execute("INSERT OR REPLACE INTO todo_avatar VALUES(1,?,?)",
                                         decode_image(body["avatar"], AVATAR_LIMIT))
                    if body.get("prune_wallpapers"):
                        keep = body["state"].get("gallery", [])
                        if not isinstance(keep, list) or len(keep) > 50:
                            raise ValueError("背景数量过多")
                        marks = ",".join("?" for _ in keep)
                        conn.execute(f"DELETE FROM todo_wallpapers WHERE id NOT IN ({marks})", keep)
                    if "background" in body:
                        save_personal_settings(conn, {k: v for k, v in body["background"].items()
                                                      if k in ("background_image", "background_fit", "background_opacity")})
                self._send_json({"revision": body["revision"] + 1})
            else:
                self._send_json({"error": "Not found"}, 404)
        except ValueError as exc:
            self._send_json({"error": str(exc)}, 400)
        except Exception as exc:
            self._send_json({"error": str(exc)}, 500)


def main():
    init_db()
    if "--init-only" in sys.argv:
        print("Database initialized.")
        return

    server = ThreadingHTTPServer((SERVER_HOST, SERVER_PORT), PlannerHandler)
    print(f"Personal Todo running at http://{SERVER_HOST}:{SERVER_PORT}")
    print("Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down...")
        server.server_close()


if __name__ == "__main__":
    main()
