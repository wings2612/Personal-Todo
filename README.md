# Personal Rhythm

macOS 个人日程应用。当前源码基线为 v0.14，界面仍为旧版。下一阶段的简化方案见 [V2 需求](docs/REFACTOR_V2.md) 和 [每日模板](docs/规划表.md)。

## 本地预览

在项目根目录使用 Python 3，建议 3.11 或更高。浏览器预览使用标准库，桌面封装另需 macOS 工具。

```bash
bash run.sh
```

访问 http://127.0.0.1:8765 ，按 Ctrl+C 停止。首次启动会在 data/planner.db 创建演示数据。演示项目含个人学习方向，规划表含日常作息，建议使用私有仓库。

## 代码位置

| 路径 | 用途 |
| --- | --- |
| frontend/ | HTML、CSS、JavaScript 和头像、桌宠资源 |
| backend/app.py | HTTP 接口和静态文件服务 |
| backend/services/ | 排程、英语、数学、通知、个性化与 AI 逻辑 |
| backend/schema.sql、backend/db.py | SQLite 表定义与迁移 |
| backend/seed.py | 空库初始内容，整理时泛化了导师姓名 |
| desktop/、backend/desktop.py | Swift 窗口、内置 Python 服务和构建脚本 |

## 构建 macOS 应用

在 Mac 安装 Xcode 命令行工具和 Python 3 后，在项目根目录运行以下命令。构建脚本要求输出位置没有同名应用。

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install pyinstaller
bash desktop/build.sh dist/local
```

生成的 dist/local/Personal Rhythm.app 使用本地临时签名，供本机测试。不要提交 dist。

## 升级与备份

先退出应用，备份整个 `~/Library/Application Support/Personal Rhythm/` 和原项目的 `data/`。桌面版默认使用前者，首次运行可能从 `~/Projects/software/data/planner.db` 导入。浏览器版默认使用当前项目的 data/。设置过 PERSONAL_RHYTHM_DATA_DIR 时以实际路径为准。背景与设置可能保存在数据库中。保留旧版和原始 ZIP，切勿用演示库覆盖个人库。

## 开发检查

```bash
python3 -m compileall -q backend
node --check frontend/app.js
bash -n desktop/build.sh
PERSONAL_RHYTHM_DATA_DIR="$(mktemp -d)" python3 backend/app.py --init-only
```

Node 仅用于语法检查。Mac 上另验窗口、睡眠唤醒、背景、头像轮换和旧数据迁移。
