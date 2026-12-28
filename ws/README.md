# Ws To-Do 1.2.0 试用版

这是两个独立客户端。设备无需安装 Python、浏览器或服务器。日程、头像、背景和指令均由本机处理。没有账户或跨设备同步，首次启动使用内置模板。与 Personal Todo 1.1.1 分开存储，无需卸载旧应用。卸载 Android 客户端会删除它的本地数据。

## Mac 试用版的隔离与存储

本地与非标签构建使用与 1.1.1 相同的临时签名方式，未启用 App Sandbox。应用失去了该沙盒对文件和网络的系统级限制。仅加载包内页面，页面内容安全策略默认拒绝外部连接，数据通过本地 SQLite 接口保存。试用前请核对来源。标签构建仍要求启用沙盒并通过启动测试，当前已知部分 Mac 在此配置下无法启动。

试用数据库位于 `~/Library/Application Support/WsTodo/ws.sqlite`。此前沙盒构建的数据库在应用容器里，两者与 Personal Todo 1.1.1 各自独立。不会自动导入或删除旧数据。切换签名配置后原记录不会自动出现。

## 安装

- macOS 13 或更新的 Apple Silicon Mac。下载 Actions 的 macos artifact，解压下载包和里面的 ZIP，把 Ws To-Do.app 拖入「应用程序」。目前为 ad hoc 临时签名，未公证。macOS 可能拦截首次启动。只在核对来源后通过「系统设置 → 隐私与安全性」允许该应用。请勿关闭系统防护。
- Android 9 或更新版本，建议更新系统 WebView。安装文件名含 trial 的 APK。仅需为安装文件的来源临时允许安装未知应用。打开后点击顶部渐变头像进入设置，选择本机图片并裁切。最大 20 MB，转成最长边不超过 1600 像素的静态 JPEG 存入本机数据库。恢复渐变会清除自定义头像。
- 试用 APK 使用测试签名和独立包名 io.github.wings2612.wstodo.trial。不同构建环境的签名可能不同，不保证互相覆盖。建议本人和朋友使用同一个已验证文件。正式包名 io.github.wings2612.wstodo 与试用版隔离。
- 编辑 Android 日程时可勾选「开始时提醒」，Android 13 及以上会在首次开启时请求通知权限。使用非精确闹钟，省电策略可能造成延迟。重启或更换时区时重排。通知只显示通用提示，不展示日程名称。
- 快速输入可选择离线调整。示例为「明天下午两点到五点外出，晚训保留」。仅解析今天或明天的单段外出、出门、开会、休息、留空及晚训保留指令。没有内置大模型，不会尝试连接 Ollama 或任何网络 API。

## 构建与验证

在仓库根目录操作。Mac 构建时需要 Python 3.9+，运行时不需要。ws/package.py 从 frontend 生成两份本地页面，使用允许列表打包。ws/local.js 调用受限的本机键值接口。两端用各自的 SQLite 存储，Android 通过分块避免大图片超出 CursorWindow。应用不会读取旧项目的数据库。

- 在 Apple Silicon Mac 本地运行 `bash macos/test-local.sh` 即可构建并检查首页与 SQLite 读写。追加 `--open` 可在检查通过后定位应用并正常启动。每次创建独立的 dist/trial.* 目录，不覆盖已有应用。测试使用内存数据库，退出后清空，不上传日志。
- Mac 安装 Xcode 命令行工具后运行 `bash macos/build.sh`。输出 dist/Ws To-Do.app，已有产物时请传其他输出目录。
- Android 使用 JDK 17、SDK 35、Build Tools 35.0.0。设置 ANDROID_HOME 后运行 `cd android && ./gradlew :app:assembleTrial`。APK 位于 app/build/outputs/apk/trial/。不包含 CPU 专用库。Wrapper 固定了 Gradle 下载校验值。
- 在项目根目录运行 `node --test tests/*.js ws/*.test.js` 和 `python3 -B -m unittest discover -s tests`。另用 `python3 ws/check_apk.py android/app/build/outputs/apk/trial/app-trial.apk` 检查打包资源，使用 apksigner verify 检查签名。
- 只有测试数据可进入 CI。原生测试还需要覆盖断网启动、编辑和强退后重新打开、00:30 跨天、动态头像或静态裁切、系统主题、键盘避让、通知权限拒绝与重启恢复。

## 自动构建与正式签名

工作流加入默认分支后，可在 Actions 中选择 Ws To-Do packages → Run workflow，选择 both、macos 或 android。试用产物保存在 Actions Artifacts，不会创建 Release。功能分支 feature/ws-todo-1.2 的推送也会触发试用验证。

只有经授权的正式版本才推送匹配 ws/VERSION 的三段式 v 标签。版本号每段应单调升级，次版本和补丁号须小于 1000。系统版本代码按 主版本 × 1000000 + 次版本 × 1000 + 补丁号 计算。两端必需构建均成功后才发布安装包和 SHA256SUMS.txt。历史版本不覆盖。

正式 Android 签名密钥只在可信设备上生成一次，放在仓库之外。下例由 keytool 交互式询问密码。

```sh
umask 077
keytool -genkeypair -keystore "$HOME/ws-todo-release.jks" -storetype JKS -alias wstodo -keyalg RSA -keysize 3072 -validity 20000
```

将密钥库和密码分开离线备份，保留至少两份加密备份，核对证书指纹并测试恢复。在私有仓库的 Actions Secrets 配置 WS_KEY_BASE64（密钥库的 Base64）、WS_KEY_ALIAS、WS_STORE_PASSWORD 和 WS_KEY_PASSWORD。不要把任何密钥值放进代码、聊天或日志。仅可信标签构建读取正式签名，缺少配置会终止发布。后续版本须保持正式包名、密钥不变并递增版本号。
