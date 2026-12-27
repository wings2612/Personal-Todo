import AppKit
import WebKit

final class RhythmApp: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate {
    private var window: NSWindow!
    private var webView: WKWebView!
    private var backend: Process?
    private var backendInput: FileHandle?
    private var address: URL?
    private var failed = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        let appMenu = NSMenu()
        let menuItem = NSMenuItem()
        let actions = NSMenu()
        actions.addItem(withTitle: "退出 Personal Rhythm", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        menuItem.submenu = actions
        appMenu.addItem(menuItem)
        let editItem = NSMenuItem()
        let editMenu = NSMenu(title: "编辑")
        for (title, action, key) in [
            ("撤销", "undo:", "z"), ("剪切", "cut:", "x"), ("复制", "copy:", "c"),
            ("粘贴", "paste:", "v"), ("全选", "selectAll:", "a")
        ] {
            editMenu.addItem(withTitle: title, action: Selector(action), keyEquivalent: key)
        }
        editItem.submenu = editMenu
        appMenu.addItem(editItem)
        NSApp.mainMenu = appMenu

        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1100, height: 760),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered, defer: false
        )
        window.title = "Personal Rhythm · 正在启动"
        window.minSize = NSSize(width: 430, height: 460)
        window.contentView = webView
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        startBackend()
    }

    private func startBackend() {
        let process = Process()
        let input = Pipe()
        let output = Pipe()
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        let project = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Projects/software")
        var environment = ProcessInfo.processInfo.environment
        if environment["PERSONAL_RHYTHM_DATA_DIR"] == nil {
            environment["PERSONAL_RHYTHM_DATA_DIR"] = support.appendingPathComponent("Personal Rhythm").path
        }
        let legacy = environment.removeValue(forKey: "PERSONAL_RHYTHM_LEGACY_DB")
            ?? project.appendingPathComponent("data/planner.db").path
        process.environment = environment
        process.executableURL = Bundle.main.resourceURL?.appendingPathComponent("rhythm-backend/rhythm-backend")
        process.arguments = [legacy]
        process.standardInput = input
        process.standardOutput = output
        process.terminationHandler = { [weak self] _ in
            DispatchQueue.main.async {
                if self?.address != nil { self?.showFailure("本地服务已停止，请重新打开应用。") }
            }
        }
        do {
            try process.run()
        } catch {
            showFailure(error.localizedDescription)
            return
        }
        backend = process
        backendInput = input.fileHandleForWriting
        let reader = output.fileHandleForReading
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            var line = Data()
            while line.count < 4096 {
                guard let byte = try? reader.read(upToCount: 1), !byte.isEmpty, byte.first != 10 else { break }
                line.append(byte)
            }
            let response = String(decoding: line, as: UTF8.self)
            DispatchQueue.main.async { self?.openBackend(response) }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 15) { [weak self] in
            if self?.address == nil { self?.showFailure("等待本地服务启动超时。") }
        }
    }

    private func openBackend(_ response: String) {
        guard !failed else { return }
        guard let url = URL(string: response), url.scheme == "http",
              url.host == "127.0.0.1", url.port != nil, backend?.isRunning == true else {
            showFailure(response.hasPrefix("ERROR ") ? String(response.dropFirst(6)) : "无法启动本地服务。")
            return
        }
        address = url
        webView.load(URLRequest(url: url))
    }

    private func showFailure(_ message: String) {
        guard !failed else { return }
        failed = true
        let alert = NSAlert()
        alert.messageText = "Personal Rhythm 无法打开"
        alert.informativeText = message
        alert.addButton(withTitle: "退出")
        alert.beginSheetModal(for: window) { _ in NSApp.terminate(nil) }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func applicationWillTerminate(_ notification: Notification) {
        try? backendInput?.close()
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let target = action.request.url
        let isLocal = target?.scheme == address?.scheme && target?.host == address?.host
            && target?.port == address?.port && address != nil
        decisionHandler(isLocal ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        window.title = "Personal Rhythm"
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        showFailure(error.localizedDescription)
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.beginSheetModal(for: window) { result in
            completionHandler(result == .OK ? panel.urls : nil)
        }
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle: "确定")
        alert.beginSheetModal(for: window) { _ in completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String,
                 defaultText: String?, initiatedByFrame frame: WKFrameInfo,
                 completionHandler: @escaping (String?) -> Void) {
        let alert = NSAlert()
        alert.messageText = prompt
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 220, height: 24))
        field.stringValue = defaultText ?? ""
        alert.accessoryView = field
        alert.window.initialFirstResponder = field
        alert.addButton(withTitle: "确定")
        alert.addButton(withTitle: "取消")
        alert.beginSheetModal(for: window) { result in
            completionHandler(result == .alertFirstButtonReturn ? field.stringValue : nil)
        }
    }
}

let app = NSApplication.shared
let delegate = RhythmApp()
app.setActivationPolicy(.regular)
app.delegate = delegate
app.run()
