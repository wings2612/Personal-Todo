PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS routine_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    exercise_start TEXT NOT NULL
);

INSERT OR IGNORE INTO routine_settings (id, exercise_start)
VALUES (1, date('now', 'localtime'));

CREATE TABLE IF NOT EXISTS planner_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    default_available_hours REAL NOT NULL CHECK (default_available_hours BETWEEN 0 AND 14)
);

INSERT OR IGNORE INTO planner_settings (id, default_available_hours) VALUES (1, 7.0);

CREATE TABLE IF NOT EXISTS personal_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    profile_mode TEXT NOT NULL DEFAULT 'manual',
    manual_profile TEXT,
    markdown_profile TEXT NOT NULL DEFAULT '',
    background_mime TEXT,
    background_data BLOB,
    background_opacity INTEGER NOT NULL DEFAULT 35,
    background_fit TEXT NOT NULL DEFAULT 'cover',
    layout TEXT NOT NULL DEFAULT 'classic' CHECK (layout IN ('classic', 'desktop'))
);
INSERT OR IGNORE INTO personal_settings (id) VALUES (1);

CREATE TABLE IF NOT EXISTS cycles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    capacity_hours REAL NOT NULL DEFAULT 56.0,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('planning', 'active', 'completed')),
    focus_notes TEXT DEFAULT '',
    review_notes TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    domain TEXT NOT NULL DEFAULT '未分类',
    track_type TEXT NOT NULL DEFAULT 'inbox' CHECK (track_type IN ('inbox', 'short_term', 'long_term', 'interest', 'idea')),
    sub_mode TEXT NOT NULL DEFAULT 'normal', -- e.g. daily_touch, vitality, body, part_time
    cycle_id INTEGER REFERENCES cycles(id) ON DELETE SET NULL,
    cycle_role TEXT DEFAULT NULL CHECK (cycle_role IN (NULL, 'focus', 'maintenance', 'paused')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'done', 'archived', 'dormant')),
    deadline TEXT DEFAULT NULL,
    estimated_hours REAL DEFAULT NULL,
    actual_hours REAL NOT NULL DEFAULT 0.0,
    max_budget_hours REAL DEFAULT NULL,
    deliverable TEXT DEFAULT '',
    resume_anchor TEXT DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    stale_threshold_days INTEGER NOT NULL DEFAULT 4,
    last_touched_at TEXT DEFAULT NULL,
    defer_count INTEGER NOT NULL DEFAULT 0,
    parent_id INTEGER REFERENCES items(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS daily_capacities (
    plan_date TEXT PRIMARY KEY,
    available_hours REAL NOT NULL,
    use_default_capacity INTEGER NOT NULL DEFAULT 0 CHECK (use_default_capacity IN (0, 1)),
    energy_level TEXT NOT NULL DEFAULT 'normal' CHECK (energy_level IN ('low', 'normal', 'high')),
    is_going_out INTEGER NOT NULL DEFAULT 0,
    outing_note TEXT DEFAULT '',
    unexpected_tasks TEXT DEFAULT '',
    confirmed_ahead INTEGER NOT NULL DEFAULT 0,
    note TEXT DEFAULT '',
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS daily_slots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    plan_date TEXT NOT NULL,
    item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    slot_type TEXT NOT NULL DEFAULT 'main' CHECK (slot_type IN ('main', 'touch', 'vitality', 'errand')),
    planned_hours REAL NOT NULL DEFAULT 1.0,
    status TEXT NOT NULL DEFAULT 'planned' CHECK (
        status IN ('planned', 'done', 'needs_triage', 'rescheduled', 'shrunk', 'deferred', 'dropped')
    ),
    note TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS outputs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER REFERENCES items(id) ON DELETE SET NULL,
    cycle_id INTEGER REFERENCES cycles(id) ON DELETE SET NULL,
    log_date TEXT NOT NULL,
    domain TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL,
    hours_spent REAL NOT NULL DEFAULT 0.0,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE IF NOT EXISTS slot_reminders (
    slot_id INTEGER PRIMARY KEY REFERENCES daily_slots(id) ON DELETE CASCADE,
    start_time TEXT NOT NULL,
    original_hours REAL NOT NULL,
    notified_at TEXT
);

CREATE TABLE IF NOT EXISTS note_deadlines (
    slot_id INTEGER PRIMARY KEY REFERENCES daily_slots(id) ON DELETE CASCADE,
    due_time TEXT NOT NULL,
    first_notice TEXT,
    last_notice TEXT,
    completed_at TEXT
);

CREATE TABLE IF NOT EXISTS english_logs (
    log_date TEXT NOT NULL,
    activity TEXT NOT NULL,
    details TEXT NOT NULL,
    output_id INTEGER NOT NULL REFERENCES outputs(id),
    PRIMARY KEY (log_date, activity)
);

CREATE TABLE IF NOT EXISTS exercise_windows (
    plan_date TEXT PRIMARY KEY,
    start_time TEXT NOT NULL CHECK (start_time IN ('16:00', '19:30'))
);

CREATE TABLE IF NOT EXISTS math_sessions (
    plan_date TEXT NOT NULL,
    period TEXT NOT NULL CHECK (period IN ('am', 'pm')),
    activity TEXT NOT NULL CHECK (activity IN ('study', 'review', 'thesis')),
    output_id INTEGER REFERENCES outputs(id),
    PRIMARY KEY (plan_date, period)
);

CREATE TABLE IF NOT EXISTS english_review_progress (
    source_date TEXT NOT NULL,
    activity TEXT NOT NULL,
    rounds INTEGER NOT NULL CHECK (rounds BETWEEN 1 AND 3),
    next_date TEXT,
    PRIMARY KEY (source_date, activity)
);

CREATE TABLE IF NOT EXISTS english_review_reminders (
    review_date TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS ai_proposals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    proposal_type TEXT NOT NULL CHECK (proposal_type IN ('cycle_plan', 'replan', 'breakdown', 'review', 'horizon_plan')),
    title TEXT NOT NULL,
    rationale TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected')),
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    resolved_at TEXT DEFAULT NULL
);

CREATE TABLE IF NOT EXISTS todo_workspace (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    revision INTEGER NOT NULL DEFAULT 0,
    payload TEXT NOT NULL DEFAULT '{}'
);
INSERT OR IGNORE INTO todo_workspace(id) VALUES (1);

CREATE TABLE IF NOT EXISTS todo_wallpapers (
    id INTEGER PRIMARY KEY,
    mime TEXT NOT NULL,
    data BLOB NOT NULL
);
