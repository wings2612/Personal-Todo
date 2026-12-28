import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("PERSONAL_RHYTHM_DATA_DIR", BASE_DIR / "data"))
DB_PATH = DATA_DIR / "planner.db"
SCHEMA_PATH = BASE_DIR / "backend" / "schema.sql"
FRONTEND_DIR = BASE_DIR / "frontend"

SERVER_HOST = "127.0.0.1"
SERVER_PORT = 8765
