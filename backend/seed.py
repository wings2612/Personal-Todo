from datetime import date, timedelta
from backend.db import get_conn, init_db


def seed_if_empty() -> bool:
    """如果数据库为空，导入符合《个人任务总清单》结构的初始周期与代表性任务。"""
    init_db()
    with get_conn() as conn:
        count = conn.execute("SELECT COUNT(*) FROM cycles").fetchone()[0]
        if count > 0:
            return False

        today = date.today()
        end_day = today + timedelta(days=13)
        cur = conn.execute(
            """
            INSERT INTO cycles (name, start_date, end_date, capacity_hours, status, focus_notes)
            VALUES (?, ?, ?, ?, 'active', ?)
            """,
            (
                f"Cycle 01 ({today.isoformat()} ~ {end_day.isoformat()})",
                today.isoformat(),
                end_day.isoformat(),
                56.0,
                "短期主推毕业论文与确定导师；长期主攻变分法与个人软件 V0.1；英语每日保持低摩擦接触。",
            ),
        )
        cycle_id = cur.lastrowid

        seed_items = [
            # 一、短期重点任务
            (
                "明确毕业论文当前进度与近期推进目标",
                "毕业论文",
                "short_term",
                "normal",
                cycle_id,
                "focus",
                (today + timedelta(days=5)).isoformat(),
                4.0,
                None,
                "输出一页论文剩余章节拆解与本周证明目标",
                "先梳理目前已有稿件与文献笔记",
                2,
            ),
            (
                "重点了解拟联系导师研究方向并准备联系邮件",
                "确定导师",
                "short_term",
                "normal",
                cycle_id,
                "focus",
                (today + timedelta(days=7)).isoformat(),
                3.0,
                None,
                "整理候选导师备选表 + 发送第一封学术介绍邮件草稿",
                "准备个人学术背景与本科成绩/论文摘要",
                2,
            ),
            (
                "兼职教学：备课与学生作业批改（控制单次耗时）",
                "兼职工作",
                "short_term",
                "part_time",
                cycle_id,
                "focus",
                (today + timedelta(days=3)).isoformat(),
                2.0,
                2.5,
                "完成本轮讲义与作业反馈，不超时投入",
                "",
                2,
            ),
            (
                "核对本科毕业手续与学位要求清单",
                "毕业衔接",
                "short_term",
                "normal",
                cycle_id,
                "maintenance",
                (today + timedelta(days=12)).isoformat(),
                1.5,
                None,
                "确认关键时间节点并填入本周期截止日",
                "",
                5,
            ),
            # 二、长期能力建设（周期内分主攻 / 维持 / 暂缓）
            (
                "数学分析与高等代数薄弱点补强",
                "数学基础",
                "long_term",
                "normal",
                cycle_id,
                "maintenance",
                None,
                6.0,
                None,
                "整理 3 个易错证明模板",
                "先回顾多元微积分与线性变换标准形笔记",
                4,
            ),
            (
                "《变分学讲义》第一变分与 Euler-Lagrange 方程",
                "高阶数学",
                "long_term",
                "normal",
                cycle_id,
                "focus",
                None,
                8.0,
                None,
                "完成 Euler-Lagrange 推导与 3 道变分习题",
                "P.1 第一章泛函极值与第一变分推导",
                3,
            ),
            (
                "微分几何与黎曼几何（本周期暂缓主攻，保留线索）",
                "高阶数学",
                "long_term",
                "normal",
                cycle_id,
                "paused",
                None,
                None,
                None,
                "待下周期或变分法节点完成后接力",
                "流形与切空间概念",
                14,
            ),
            (
                "每日英语接触：Podcast 精听 / 数学词汇复习",
                "英语",
                "long_term",
                "daily_touch",
                cycle_id,
                "focus",
                None,
                3.5,
                None,
                "每天至少 15 分钟真实语境接触，维持语感不断线",
                "English Learning Podcast 任选 1 集听写关键句",
                1,
            ),
            (
                "AI Agent 工具调用与个人日程软件 V0.1 骨架搭建",
                "软件与AI",
                "long_term",
                "normal",
                cycle_id,
                "focus",
                None,
                8.0,
                None,
                "跑通本地个人项目提醒 MVP，避免无限加功能",
                "先用 V0.1 实际记录完第一个两周周期",
                4,
            ),
            # 三、兴趣与身体维护（禁止每日惩罚打卡）
            (
                "Canon EOS R50 外出拍摄 / 曝光与构图练习",
                "摄影",
                "interest",
                "vitality",
                cycle_id,
                "maintenance",
                None,
                2.5,
                None,
                "周期内实际拍摄一组照片并筛选保留",
                "练习光圈优先与人像/街景对焦",
                10,
            ),
            (
                "纯娱乐游戏时间（保护休息，不转化成任务）",
                "游戏",
                "interest",
                "vitality",
                cycle_id,
                "maintenance",
                None,
                3.0,
                None,
                "放松恢复精力，不自责",
                "",
                10,
            ),
            (
                "下肢核心训练 + 踝关节活动度与体态调整",
                "体态锻炼",
                "interest",
                "body",
                cycle_id,
                "maintenance",
                None,
                3.0,
                None,
                "每周规律执行 2~3 次，避免久坐",
                "注意走路腿部姿态与小腿放松",
                3,
            ),
            # 四、Idea 收集池（默认休眠，不进入每日待办）
            (
                "数学探索：用 Python 构建离散曲面对比球面与椭球面测地线扰动",
                "科研Idea",
                "idea",
                "normal",
                None,
                None,
                None,
                None,
                None,
                "待毕业论文核心节点稳固后，再评估是否立项",
                "",
                30,
            ),
            (
                "AI 工具想法：图片数学题自动转 LaTeX 并入个人题库",
                "AI Idea",
                "idea",
                "normal",
                None,
                None,
                None,
                None,
                None,
                "先收集，不占用当前两周精力",
                "",
                30,
            ),
        ]

        for row in seed_items:
            (
                title,
                domain,
                track_type,
                sub_mode,
                c_id,
                cycle_role,
                deadline,
                est_hours,
                max_budget,
                deliverable,
                anchor,
                stale_days,
            ) = row
            status = "dormant" if track_type == "idea" else "active"
            conn.execute(
                """
                INSERT INTO items (
                    title, domain, track_type, sub_mode, cycle_id, cycle_role,
                    status, deadline, estimated_hours, max_budget_hours,
                    deliverable, resume_anchor, stale_threshold_days
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    title,
                    domain,
                    track_type,
                    sub_mode,
                    c_id,
                    cycle_role,
                    status,
                    deadline,
                    est_hours,
                    max_budget,
                    deliverable,
                    anchor,
                    stale_days,
                ),
            )

        # 为今天预置 3 个温和且符合真实容量的聚焦槽，展示开箱即用状态
        today_str = today.isoformat()
        initial_slots = [
            (1, "main", 2.0, "推进今日最重要的论文节点"),
            (6, "main", 1.5, "变分法第一变分推导（低摩擦衔接）"),
            (8, "touch", 0.3, "英语 15 分钟最低接触"),
        ]
        for item_id, slot_type, hours, note in initial_slots:
            conn.execute(
                "INSERT INTO daily_slots (plan_date, item_id, slot_type, planned_hours, status, note) VALUES (?, ?, ?, ?, 'planned', ?)",
                (today_str, item_id, slot_type, hours, note),
            )

        # 预置一条 AI 提案示例，体现“AI 提出草案，用户最终决策”
        conn.execute(
            """
            INSERT INTO ai_proposals (proposal_type, title, rationale, payload_json, status)
            VALUES (?, ?, ?, ?, 'pending')
            """,
            (
                "cycle_plan",
                "两周周期负荷检查与取舍建议（示例提案）",
                "当前周期已纳入论文、导师联系、兼职、变分法与软件开发。建议将黎曼几何保持为‘暂缓’，避免多头并行导致核心成果受损。",
                '{"action": "keep_paused", "target_domain": "高阶数学-微分几何", "suggested_daily_hours": 4.0}',
            ),
        )
        return True
