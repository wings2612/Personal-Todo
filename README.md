# Personal Todo

macOS 个人日程应用。v0.15 使用[每日规划 V4.1](docs/规划表.md)。默认采用 B 极简时间轴，设置中可切换到 A 山景沉浸。壁纸文件夹按导入时的内容复制，最多 50 张，每张不超过 8 MB。

## 使用

- 在日历的周视图中，时间轴从 09:00 延伸到次日 00:30。点击空白时段输入名称，或拖入未排期的周目标，调整开始和结束时间后保存。固定安排也能修改。点击列头进入当天，可恢复模板或选择特殊日。
- 普通输入只添加任务。统计页点击对应日期即可记录或取消习惯。当天未记录的习惯不会顺延。
- AI 调整支持今天或明天的单段安排，例如“今天 14 点到 17 点外出，晚训保留”。常见整点指令离线解析。其他指令尝试访问本机 Ollama 的 qwen2.5:1.5b（127.0.0.1 的 11434 端口）。请核对改排结果，下一次排程编辑前可撤销最近一次改排。
- 旧版任务与历史记录可从设置中的旧版入口访问。新版按日期保存排程，不自动导入旧排程。旧版首次升级前自动生成 before-todo-*.db。回退前请退出应用，另存当前数据库和备份，将备份副本恢复到原目录的 planner.db，再启动旧版。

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

生成的 dist/local/Personal Todo.app 使用本地临时签名，供本机测试。不要提交 dist。

## 升级与备份

先退出应用，备份整个 `~/Library/Application Support/Personal Rhythm/` 和原项目的 `data/`。桌面版默认使用前者，首次运行可能从 `~/Projects/software/data/planner.db` 导入。浏览器版默认使用当前项目的 data/。设置过 PERSONAL_RHYTHM_DATA_DIR 时以实际路径为准。背景与设置可能保存在数据库中。保留旧版和原始 ZIP，切勿用演示库覆盖个人库。

## 开发检查

```bash
python3 -m compileall -q backend
node --check frontend/todo.js
node --test tests/*.js
python3 -m unittest discover -s tests
bash -n desktop/build.sh
PERSONAL_RHYTHM_DATA_DIR="$(mktemp -d)" python3 backend/app.py --init-only
```

Node 仅用于开发检查。Mac 上另验窗口、睡眠唤醒、背景、头像轮换和旧数据迁移。
