import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("PERSONAL_RHYTHM_DATA_DIR", BASE_DIR / "data"))
DB_PATH = DATA_DIR / "planner.db"
SCHEMA_PATH = BASE_DIR / "backend" / "schema.sql"
FRONTEND_DIR = BASE_DIR / "frontend"

SERVER_HOST = "127.0.0.1"
SERVER_PORT = 8765

# 原则 7：真实容量预设（不假设每天十几个小时有效工作）
DEFAULT_CYCLE_DAYS = 14
DEFAULT_CYCLE_CAPACITY_HOURS = 56.0

# 长期防生疏与兴趣反挤压默认阈值（天）
DEFAULT_LONG_TERM_STALE_DAYS = 4
DEFAULT_INTEREST_SQUEEZE_DAYS = 10

# V0.3 AI 接入预留配置（支持本地 Ollama 或 OpenAI 兼容 API）
AI_CONFIG = {
    "provider": "stub",  # 可改为 "ollama" 或 "openai_compatible"
    "base_url": "http://127.0.0.1:11434/v1",
    "model": "qwen2.5:7b",
    "api_key": "",
}
