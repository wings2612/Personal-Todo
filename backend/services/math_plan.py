import math
from datetime import date, timedelta

from backend.db import get_conn


ACTIVITIES = {"study": "数学学习", "review": "数学复习", "thesis": "论文推进"}
PERIODS = ("am", "pm")
HOURS = 1.5


def get_math_plan(conn, day):
    plan_date = day.isoformat()
    saved = conn.execute(
        "SELECT * FROM math_sessions WHERE plan_date = ?", (plan_date,)
    ).fetchall()
    if saved:
        by_period = {row["period"]: row for row in saved}
        return [
            {"date": plan_date, "period": period, "activity": by_period[period]["activity"],
             "hours": HOURS, "done": by_period[period]["output_id"] is not None, "suggested": False}
            for period in PERIODS
        ]

    recent = conn.execute(
        """
        SELECT activity, MAX(plan_date) AS latest FROM math_sessions
        WHERE plan_date < ? AND output_id IS NOT NULL GROUP BY activity
        """,
        (plan_date,),
    ).fetchall()
    last_seen = {entry["activity"]: entry["latest"] for entry in recent}
    urgent_thesis = conn.execute(
        """
        SELECT 1 FROM items WHERE domain LIKE '%论文%' AND status = 'active'
          AND deadline BETWEEN ? AND ? LIMIT 1
        """,
        (plan_date, (day + timedelta(days=7)).isoformat()),
    ).fetchone()
    ranked = sorted(ACTIVITIES, key=lambda key: last_seen.get(key, ""))
    if urgent_thesis:
        ranked.remove("thesis")
        ranked.insert(0, "thesis")
    return [
        {"date": plan_date, "period": period, "activity": activity, "hours": HOURS,
         "done": False, "suggested": True}
        for period, activity in zip(PERIODS, ranked)
    ]


def _store_choices(conn, plan_date, choices):
    for period, activity in zip(PERIODS, choices):
        conn.execute(
            """
            INSERT INTO math_sessions (plan_date, period, activity) VALUES (?, ?, ?)
            ON CONFLICT(plan_date, period) DO UPDATE SET activity = excluded.activity
            WHERE math_sessions.output_id IS NULL
            """,
            (plan_date, period, activity),
        )


def save_math_plan(payload):
    try:
        day = date.fromisoformat(payload.get("date"))
    except (TypeError, ValueError):
        raise ValueError("请选择有效日期") from None
    today = date.today()
    if not today <= day <= today + timedelta(days=3):
        raise ValueError("可调整今天至未来 3 天的数学安排")
    choices = [payload.get(period) for period in PERIODS]
    if not all(isinstance(choice, str) and choice in ACTIVITIES for choice in choices):
        raise ValueError("请选择上午和下午的活动")
    if choices[0] == choices[1]:
        raise ValueError("上午和下午请选择两项不同的活动")
    with get_conn() as conn:
        conn.execute("BEGIN IMMEDIATE")
        plan = get_math_plan(conn, day)
        if any(block["done"] and block["activity"] != activity for block, activity in zip(plan, choices)):
            raise ValueError("已记录产出的时段不能改为其他活动")
        _store_choices(conn, day.isoformat(), choices)
        return {"math_plan": get_math_plan(conn, day)}


def record_math_output(payload):
    period = payload["math_period"]
    summary = payload.get("summary")
    if period not in PERIODS or not isinstance(summary, str) or not summary.strip():
        raise ValueError("请选择数学时段并填写实际产出")
    try:
        hours = float(payload.get("hours_spent", 0))
    except (TypeError, ValueError):
        raise ValueError("请输入有效的实际耗时") from None
    if not math.isfinite(hours) or not 0 <= hours <= 24:
        raise ValueError("实际耗时应在 0 到 24 小时之间")
    day = date.today()
    with get_conn() as conn:
        conn.execute("BEGIN IMMEDIATE")
        plan = get_math_plan(conn, day)
        block = next(item for item in plan if item["period"] == period)
        if payload.get("math_activity") != block["activity"] or block["done"]:
            raise ValueError("数学安排已有变动，请刷新后再记录")
        _store_choices(conn, day.isoformat(), [item["activity"] for item in plan])
        cycle = conn.execute("SELECT id FROM cycles WHERE status = 'active' ORDER BY id DESC LIMIT 1").fetchone()
        activity = block["activity"]
        result = conn.execute(
            "INSERT INTO outputs (cycle_id, log_date, domain, summary, hours_spent) VALUES (?, ?, ?, ?, ?)",
            (cycle["id"] if cycle else None, day.isoformat(), "论文" if activity == "thesis" else "数学",
             f"{ACTIVITIES[activity]} · {summary.strip()}", hours),
        )
        conn.execute(
            "UPDATE math_sessions SET output_id = ? WHERE plan_date = ? AND period = ?",
            (result.lastrowid, day.isoformat(), period),
        )
        return dict(conn.execute("SELECT * FROM outputs WHERE id = ?", (result.lastrowid,)).fetchone())
