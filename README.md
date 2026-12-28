# Personal Todo

macOS 个人日程应用。v1.1.1 使用[每日规划 V4.1](docs/规划表.md)。默认采用 B 极简时间轴，设置中可切换到 A 山景沉浸。壁纸文件夹按导入时的内容复制，最多 50 张，每张不超过 8 MB。

## 使用

- 在「设置 → 固定任务」里改名，默认从今天生效，也可选择全部日期。相同固定任务的多个时段会一起更新。单日改名、已清空的时段和独立任务不会被覆盖。再次编辑时可恢复原名。

- 在日历的周视图中，时间轴从 09:00 延伸到次日 00:30。点击空白时段输入名称，或拖入未排期的周目标，调整开始和结束时间后保存。固定安排也能修改。点击列头进入当天，可恢复模板或选择特殊日。
- 普通输入只添加任务。统计页点击对应日期即可记录或取消习惯。当天未记录的习惯不会顺延。
- AI 调整支持今天或明天的单段安排，例如“今天 14 点到 17 点外出，晚训保留”。常见整点指令离线解析。其他指令尝试访问本机 Ollama 的 qwen2.5:1.5b（127.0.0.1 的 11434 端口）。请核对改排结果，下一次排程编辑前可撤销最近一次改排。
- 在设置的「头像」中选择「动态表情」或「自定义头像」。前者可点击切换，也可每 10 分钟自动轮换。后者支持不超过 20 MB 的 JPG、PNG、GIF 或 WebP。拖动图片并调整缩放后保存，原图保存在本地，可重新裁切。
- 今日、日视图与周课表按上午 09:00、下午 13:00、晚上 19:00 分段，午饭和休息归入上午。

## 本地预览

在项目根目录使用 Python 3，建议 3.11 或更高。浏览器预览使用标准库，桌面封装另需 macOS 工具。

```bash
bash run.sh
```

访问 http://127.0.0.1:8765 ，按 Ctrl+C 停止。首次启动会在 data/planner.db 初始化本地数据库。

## 代码位置

| 路径 | 用途 |
| --- | --- |
| frontend/ | HTML、CSS、JavaScript 和头像资源 |
| backend/app.py | HTTP 接口和静态文件服务 |
| backend/services/ | 头像、背景与日程调整逻辑 |
| backend/schema.sql、backend/db.py | SQLite 表定义与迁移 |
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

v1.1 首次启动将清除早于 1.0 的旧排程、提醒和旧任务，并移除桌宠设置。1.0 中的日程、任务、习惯和背景不受影响。迁移成功后不再保留旧排程的临时副本。应用不会从其他项目自动导入数据。

如需回退，请在升级前退出应用并自行备份数据。桌面版默认使用 `~/Library/Application Support/Personal Rhythm/`，浏览器预览使用项目下的 `data/`。设置过 PERSONAL_RHYTHM_DATA_DIR 时以实际路径为准。

## 开发检查

```bash
python3 -m compileall -q backend
node --check frontend/todo.js
node --check frontend/avatar.js
node --test tests/*.js
python3 -m unittest discover -s tests
bash -n desktop/build.sh
PERSONAL_RHYTHM_DATA_DIR="$(mktemp -d)" python3 backend/app.py --init-only
```

Node 仅用于开发检查。Mac 上另验窗口、睡眠唤醒、背景、头像轮换和旧数据迁移。
