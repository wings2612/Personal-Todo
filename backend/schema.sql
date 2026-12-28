CREATE TABLE IF NOT EXISTS personal_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    background_mime TEXT,
    background_data BLOB,
    background_opacity INTEGER NOT NULL DEFAULT 35,
    background_fit TEXT NOT NULL DEFAULT 'cover'
);
INSERT OR IGNORE INTO personal_settings (id) VALUES (1);

CREATE TABLE IF NOT EXISTS todo_avatar (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    mime TEXT NOT NULL,
    data BLOB NOT NULL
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
