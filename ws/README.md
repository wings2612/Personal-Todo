# Ws To-Do · 开发与构建

[下载与安装](../README.md) · [macOS 版本](VERSION) · [Android 版本](../android/VERSION)

三个客户端共用 `frontend/` 的界面和日程逻辑。`ws/package.py` 打包本地资源，`ws/local.js` 通过 Swift、C# 或 Kotlin 接口读写设备上的 SQLite 数据库。

## 本地构建

在仓库根目录执行命令。构建需要 Python 3.9 及以上。

| 平台 | 开发环境 | 命令 |
| --- | --- | --- |
| macOS | Apple Silicon、macOS 13+、Xcode 命令行工具 | `bash macos/test-local.sh --open` |
| Windows | .NET 10 SDK、Python 3.9+、WebView2 | `dotnet publish windows/WsTodo.csproj -c Release -o dist/windows` |
| Android | JDK 17、Android SDK 35、Build Tools 35.0.0，设置 `ANDROID_HOME` | `(cd android && ./gradlew :app:assembleTrial)` |

Mac 脚本先用内存数据库检查首页和读写，成功后打开应用。V1.2 的 Mac 安装包未启用 App Sandbox，数据库位于 `~/Library/Application Support/WsTodo/ws.sqlite`。

Android 测试包使用独立包名和数据目录。卸载会删除该应用的本地数据。

## 检查与发布

```sh
node --test tests/*.js ws/*.test.js
python3 -B -m unittest discover -s tests
python3 ws/check_apk.py android/app/build/outputs/apk/trial/app-trial.apk
```

Android 构建始终使用空白模板。发布前更新对应平台的版本文件，双平台标签发布时两者须一致，在两端验证离线启动、跨天切换和重启后数据保留。

Android 正式包沿用 `io.github.wings2612.wstodo` 和原签名密钥。密钥库与密码分开备份，禁止提交到仓库。[GitHub Actions](../.github/workflows/ws.yml) 正式签名需要配置 `WS_KEY_BASE64`、`WS_KEY_ALIAS`、`WS_STORE_PASSWORD` 和 `WS_KEY_PASSWORD`。

### macOS 单独发布

在 Apple Silicon Mac 上运行 `bash macos/package-local.sh`，完成签名、隔离 SQLite 启动检查、ZIP 和 SHA-256 校验。沿用 V1.2 数据目录。只发布 ZIP 和校验文件。Mac 独立版本使用 `mac-v1.3.0` 形式的标签，避免触发双平台工作流。

桌面任务扩展位于 `ws/mac_tasks.js`，由 `ws/mac_tasks.py` 注入 Mac 的打包资源。旧任务缺少 `kind` 时按普通任务展示，旧完成记录没有时间戳时不猜测完成日期。


### Windows 本机检查

在 Windows PowerShell 中运行 `Start-Process .\dist\windows\WsTodo.exe -ArgumentList '--smoke-test' -Wait -PassThru`。退出码 0 表示 WebView2 启动、空白模板、默认头像、首次作息设置、任务池和 SQLite 读写正常。测试使用临时浏览器目录和内存数据库。打包时仅分发 WsTodo.exe，使用 `windows-v1.3.0` 形式的独立标签。

### 本地迁移任务池（开发分支）

1. 在源设备打开「设置 → 任务池迁移 → 导出配置」，将 JSON 保存到本机。文件是明文，含任务备注，请通过自己信任的方式传输，例如 U 盘。
2. 在新设备设置作息时间，再打开「设置 → 任务池迁移 → 导入配置」，选择文件，查看数量与冲突列表。
3. 确认导入后，固定任务从导入当天开始按本地日期重复，单日安排优先。临时想法和未完成任务不自动占用时间段。可在下次修改前点击「撤销导入」，期间重启应用也有效。

文件格式为 `ws-todo-pool` 第 1 版，最大 4 MB。普通任务和临时想法按 ID 去重，保留星标、分类、备注、周目标与截止日期。Android 的长期任务池对应桌面端临时想法。固定任务导出当前有效名称和重复时段，同名多时段分成多条规则。已有相同 ID 或同名同周期同时段的规则跳过。冲突、超出目标作息的时段不写入。重复导入不会同步修改或删除记录。

文件不包含完成历史、具体日期的日程、打卡、提醒、头像、背景或设备设置。源端和目标端都需使用支持此功能的版本。
