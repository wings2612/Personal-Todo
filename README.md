# Ws To-Do

面向 macOS、Windows 和 Android 的离线日程应用。打开「今日」就能看到正在进行的安排和下一项任务。数据只保存在各自设备上。

## 下载

| 平台 | 安装包 | 安装方式 |
| --- | --- | --- |
| macOS V1.4.0 · Apple Silicon · macOS 13 及以上 | [下载 ZIP](https://github.com/wings2612/Personal-Todo/releases/download/v1.4.0/Ws-To-Do-v1.4.0-macOS-arm64.zip) | 解压后将 Ws To-Do.app 拖入「应用程序」 |
| Windows V1.4.0 · Windows 10/11 x64 | [下载 ZIP](https://github.com/wings2612/Personal-Todo/releases/download/v1.4.0/Ws-To-Do-v1.4.0-Windows-x64.zip) | 解压后双击 WsTodo.exe |
| Android V1.4.0 · Android 9 及以上 | [下载 APK](https://github.com/wings2612/Personal-Todo/releases/download/v1.4.0/Ws-To-Do-v1.4.0-Android.apk) | V1.3.0 用户直接覆盖安装，请勿卸载 |

Mac 版采用临时签名，未经 Apple 公证。首次打开如遇系统拦截，请先核对下载来源和 [SHA-256 校验值](https://github.com/wings2612/Personal-Todo/releases/download/v1.4.0/SHA256SUMS.txt)。

Android 首次安装时日程和习惯为空。点击「＋ 添加日程」开始安排，或在「设置 → 固定任务」建立自己的模板。

Windows 版使用空白模板，保留桌面头像和动画。可直接进入应用。数据保存在 `%LOCALAPPDATA%\WsTodo\ws.sqlite`，升级时只替换程序。无需单独安装 .NET。若电脑缺少 [WebView2 运行时](https://developer.microsoft.com/microsoft-edge/webview2/)，请从微软官网下载。EXE 未做商业代码签名，下载后可核对 [SHA-256 校验值](https://github.com/wings2612/Personal-Todo/releases/download/v1.4.0/SHA256SUMS.txt)。

## V1.4 本地迁移

启动时无需填写作息。尚未配置时，使用日历或安排日程才会提示并跳到「设置 → 每日作息」，可以取消。导入已有作息的文件后无需重复填写。

两台设备都升级后，在源设备「设置 → 日程与任务迁移 → 导出配置」。将 JSON 文件通过可信方式转到新设备，选择「导入配置」，核对预览再确认。导出文件为明文，请妥善保管。

- 包含作息与固定规则、逐日安排、任务池、已完成记录、星标、备注、截止日、周目标、提醒时间和习惯打卡。
- 保留目标设备的头像、背景、模糊、主题和其他外观设置。系统通知权限需在设备上单独授予。
- 完整导入会替换本机日程和记录，保留最近一次替换前的本机备份。可通过「恢复导入前数据」切换回来。备份不会写入导出文件。

## macOS 和 Windows V1.3

- 在任务池里管理临时想法、任务和固定任务。三组均可独立折叠，固定任务默认收起。想法不需要截止日，准备行动时可编辑类型转成任务。
- 点击星号将任务置顶。在「今日」的当前活动下方查看最近到期的任务。周日历支持将任务拖入灵活安排和空白时段。
- 勾选任务后显示划线并移入「已完成」。点击勾号可恢复任务。固定任务只保留在日历中，不会自动生成完成记录。

## Android V1.3

**安装前请注意**　Android 沿用 V1.3.0 的签名。V1.2.x 的签名不同，无法直接覆盖安装，请勿卸载仍有重要记录的旧版。

- 点击左上角 ☰ 打开侧栏，底部是设置。宽屏默认显示侧栏。
- 在「设置 → 每日作息」确认起床和睡觉时间。例如 08:00 到次日 00:30，凌晨 00:15 的日程仍属于前一天。起止时间相同表示完整的 24 小时。
- 在「任务池」新建长期任务，或编辑普通待办并勾选「放入任务池」。取消勾选即可转回待办。已有的日程仍会保留。

## 使用

- **日历**　按日、周或月查看安排。在周课表中点击空白时段，即可添加日程。
- **固定任务**　在「设置 → 固定任务」中新增、改名或删除重复安排。临时替换某天的任务后，删除替换项即可恢复当天的固定安排。
- **任务与统计**　管理待办和周目标，按日期记录或补录习惯次数。

[三端更新说明](https://github.com/wings2612/Personal-Todo/releases/tag/v1.4.0) · [开发与构建](ws/README.md)
