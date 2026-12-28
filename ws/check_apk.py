"""Validate the complete WebView resource allowlist before publishing a build."""
import sys
from zipfile import ZipFile

with ZipFile(sys.argv[1]) as apk:
    names = apk.namelist()
    assets = {n for n in names if n.startswith("assets/") and not n.endswith("/")}
    expected = {"assets/" + p for p in (
        "index.html", "avatar.js", "schedule.js", "todo.js", "local.js",
        "todo.css", "assets/mountains.svg"
    )}
    if assets != expected:
        raise SystemExit(f"Unexpected asset changes: {assets ^ expected}")
    if any(n.lower().endswith((".gif",".db",".sqlite",".jks",".keystore")) for n in names):
        raise SystemExit("Unexpected database, key or animation")
    for n in assets:
        if b"mascot" in apk.read(n).lower():
            raise SystemExit(f"Unexpected desktop avatar reference in {n}")
    print("Verified offline assets:", sorted(assets))
    code = "\n".join(apk.read(n).decode("utf-8") for n in assets if n.endswith((".html", ".js")))
    if "habits: []" not in code or "const fixedTasks = new Map();" not in code:
        raise SystemExit("Missing empty Android defaults")
    for marker in ("const routine =", "数学（论文）", "英语单词", "睡前放松", "跟课", "晚训", "领工资", "摄影", "特殊日安排"):
        if marker in code:
            raise SystemExit("Personal preset found in Android assets")
