import json
import re
import mimetypes
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlparse

BASE_DIR = Path(__file__).resolve().parent.parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from backend.config import FRONTEND_DIR, SERVER_HOST, SERVER_PORT
from backend.db import get_conn, init_db
from backend.services.personal_skill import _decode_background, personal_settings, background_image, save_personal_settings
from backend.seed import seed_if_empty
from backend.services import ai_copilot, english, english_review, note_tasks, notifier, planner_service
from backend.services.math_plan import save_math_plan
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
        # Settings carries the image as Base64 along with the other form fields.
        limit = 12 * 1024 * 1024 if path in ("/api/settings", "/api/todo", "/api/todo/wallpaper") else 8 * 1024 * 1024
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
            elif path == "/api/today":
                self._send_json(planner_service.get_today_dashboard())
            elif path == "/api/horizon":
                self._send_json(planner_service.get_horizon(days=3))
            elif path == "/api/cycle":
                self._send_json(planner_service.get_cycle_overview())
            elif path == "/api/items":
                self._send_json(planner_service.get_backlog_and_ideas())
            elif path == "/api/review":
                self._send_json(planner_service.get_review_summary())
            elif path == "/api/settings":
                self._send_json(planner_service.get_planner_settings())
            elif path == "/api/background":
                with get_conn() as conn:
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
                                            _decode_background(body["image"])).lastrowid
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
            elif path == "/api/settings":
                self._send_json(planner_service.save_planner_settings(body.get("default_available_hours"), body.get("english_profile"), body.get("personal")))
            elif path == "/api/settings/layout":
                layout = body.get("layout")
                with get_conn() as conn:
                    save_personal_settings(conn, {"layout": layout})
                self._send_json({"layout": layout})
            elif path == "/api/items":
                item = planner_service.capture_item(body)
                self._send_json({"item": item}, 201)
            elif path.startswith("/api/items/") and path.endswith("/update"):
                item_id = int(path.split("/")[3])
                item = planner_service.update_item(item_id, body)
                self._send_json({"item": item})
            elif path.startswith("/api/items/") and path.endswith("/delete"):
                item_id = int(path.split("/")[3])
                self._send_json(planner_service.archive_item(item_id))
            elif path == "/api/capacity":
                cap = planner_service.set_daily_capacity(
                    available_hours=body.get("available_hours"),
                    energy_level=body.get("energy_level", "normal"),
                    plan_date=body.get("plan_date"),
                )
                self._send_json({"capacity": cap})
            elif path == "/api/horizon/checkin":
                res = planner_service.save_day_checkin(body)
                self._send_json(res)
            elif path == "/api/horizon/note-tasks":
                self._send_json({"tasks": note_tasks.suggest_note_tasks(
                    body.get("outing_note"), body.get("unexpected_tasks")
                )})
            elif path == "/api/slots":
                slot = planner_service.add_daily_slot(
                    item_id=int(body["item_id"]),
                    planned_hours=float(body.get("planned_hours", 1.0)),
                    slot_type=body.get("slot_type", "main"),
                    note=body.get("note", ""),
                    plan_date=body.get("plan_date"),
                    reminder_time=body.get("reminder_time"),
                )
                self._send_json({"slot": slot}, 201)
            elif path.startswith("/api/slots/") and path.endswith("/reminder"):
                slot_id = int(path.split("/")[3])
                self._send_json(planner_service.update_slot_reminder(slot_id, body.get("reminder_time")))
            elif path.startswith("/api/slots/") and path.endswith("/delete"):
                slot_id = int(path.split("/")[3])
                res = planner_service.remove_daily_slot(slot_id)
                self._send_json(res)
            elif path.startswith("/api/triage/") and path.endswith("/resolve"):
                slot_id = int(path.split("/")[3])
                res = planner_service.resolve_triage(
                    slot_id=slot_id,
                    decision=body["decision"],
                    new_hours=body.get("new_hours"),
                )
                self._send_json(res)
            elif path == "/api/outputs":
                out = planner_service.log_output(body)
                self._send_json({"output": out}, 201)
            elif path == "/api/english":
                self._send_json(english.record_english(body))
            elif path == "/api/english/phrase-practice":
                self._send_json(english.suggest_phrase_practice(body))
            elif path == "/api/math-plan":
                self._send_json(save_math_plan(body))
            elif path == "/api/exercise-window":
                self._send_json(planner_service.save_exercise_window(body))
            elif path == "/api/english/review/start":
                self._send_json(english_review.start_review())
            elif path == "/api/english/review/submit":
                self._send_json(english_review.submit_review(body))
            elif path == "/api/ai/replan":
                prop = ai_copilot.generate_replan_proposal(
                    remaining_hours=float(body.get("remaining_hours", 2.0)),
                    reason=body.get("reason", "临时事项打断"),
                )
                self._send_json({"proposal": prop}, 201)
            elif path == "/api/ai/horizon":
                prop = ai_copilot.generate_horizon_proposal(plan_date=body["plan_date"])
                self._send_json({"proposal": prop}, 201)
            elif path == "/api/ai/review":
                prop = ai_copilot.generate_cycle_review_proposal(cycle_id=int(body.get("cycle_id", 1)))
                self._send_json({"proposal": prop}, 201)
            elif path.startswith("/api/proposals/") and path.endswith("/resolve"):
                prop_id = int(path.split("/")[3])
                res = planner_service.resolve_ai_proposal(prop_id, body["decision"])
                self._send_json({"proposal": res})
            elif path == "/api/notify/test":
                ok = notifier.send_macos_notification(
                    title=body.get("title", "Personal Todo 提醒测试"),
                    message=body.get("message", "本地提醒模块已就绪，保持节奏与产出。"),
                )
                self._send_json({"sent": ok})
            elif path == "/api/notify/check-horizon":
                horizon = planner_service.get_horizon(days=3)
                unconfirmed = [d for d in horizon["days"][1:] if not d["confirmed_ahead"]]
                sent = False
                if unconfirmed:
                    labels = "、".join(f"{d['relative_label']}({d['weekday_label']})" for d in unconfirmed)
                    sent = notifier.send_macos_notification(
                        title="提前 2-3 天日程问询",
                        message=f"请确认 {labels} 是否需要出门或有突发短期任务。",
                    )
                self._send_json({"unconfirmed": len(unconfirmed), "sent": sent})
            else:
                self._send_json({"error": "Not found"}, 404)
        except ValueError as exc:
            self._send_json({"error": str(exc)}, 400)
        except Exception as exc:
            self._send_json({"error": str(exc)}, 500)


def main():
    init_db()
    seeded = seed_if_empty()
    if "--init-only" in sys.argv:
        print(f"Database initialized (seeded={seeded}).")
        return

    server = ThreadingHTTPServer((SERVER_HOST, SERVER_PORT), PlannerHandler)
    Thread(target=notifier.run_reminders, daemon=True).start()
    print(f"Personal Todo running at http://{SERVER_HOST}:{SERVER_PORT}")
    print("Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down...")
        server.server_close()


if __name__ == "__main__":
    main()
