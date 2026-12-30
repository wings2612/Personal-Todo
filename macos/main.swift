import AppKit
import UniformTypeIdentifiers
import WebKit
import SQLite3

private let home = URL(string:"wstodo://app/index.html")!

// Only serve immutable bundle resources, never arbitrary user files or a server.
final class BundlePages: NSObject, WKURLSchemeHandler {
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, url.host == "app",
              let root = Bundle.main.resourceURL?.appendingPathComponent("web") else {
            task.didFailWithError(URLError(.badURL))
            return
        }
        let file = root.appendingPathComponent(url.path).standardizedFileURL
        guard file.path.hasPrefix(root.standardizedFileURL.path + "/"),
              let bytes = try? Data(contentsOf: file) else {
            if smokeTest { print("::error::Missing bundled file: \(url.path)") }
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        let mime = ["html":"text/html","js":"application/javascript","css":"text/css",
                    "svg":"image/svg+xml","gif":"image/gif","png":"image/png"][file.pathExtension]
        let response = URLResponse(url:url, mimeType:mime, expectedContentLength:bytes.count, textEncodingName:nil)
        task.didReceive(response)
        task.didReceive(bytes)
        task.didFinish()
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

enum StorageError: Error { case invalid }
private let exportTest = CommandLine.arguments.contains("--ws-test-local-export")
private let smokeTest = exportTest || CommandLine.arguments.contains("--ws-smoke-test")
let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

final class LocalStore: NSObject, WKScriptMessageHandlerWithReply {
    private var db: OpaquePointer?
    private let queue = DispatchQueue(label: "WsTodo.persistence")
    private func run(_ sql: String, _ args: [String] = []) throws -> [String] {
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK else { throw StorageError.invalid }
        defer { sqlite3_finalize(stmt) }
        for (n, arg) in args.enumerated() {
            guard sqlite3_bind_text(stmt, Int32(n+1), arg, -1, transient) == SQLITE_OK else { throw StorageError.invalid }
        }
        var values: [String] = []
        while true {
            switch sqlite3_step(stmt) {
            case SQLITE_ROW: values.append(String(cString: sqlite3_column_text(stmt, 0)))
            case SQLITE_DONE: return values
            default: throw StorageError.invalid
            }
        }
    }

    func open() throws {
        var path = ":memory:"
        if !smokeTest {
            let fm = FileManager.default
            var folder = try fm.url(for: .applicationSupportDirectory, in: .userDomainMask,
                                    appropriateFor: nil, create: true).appendingPathComponent("WsTodo")
            try fm.createDirectory(at: folder, withIntermediateDirectories: true)
            var prefs = URLResourceValues()
            prefs.isExcludedFromBackup = true
            try folder.setResourceValues(prefs)
            path = folder.appendingPathComponent("ws.sqlite").path
        }
        guard sqlite3_open(path, &db) == SQLITE_OK else {
            throw StorageError.invalid
        }
        // Only the explicit local test opens the user's database, read-only.
        if exportTest {
            let file = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask,
                appropriateFor: nil, create: false).appendingPathComponent("WsTodo/ws.sqlite")
            var original: OpaquePointer?
            defer { sqlite3_close(original) }
            guard sqlite3_open_v2(file.path, &original, SQLITE_OPEN_READONLY, nil) == SQLITE_OK else {
                throw StorageError.invalid
            }
            var statement: OpaquePointer?
            defer { sqlite3_finalize(statement) }
            guard sqlite3_prepare_v2(original, "SELECT v FROM kv WHERE k='workspace'", -1, &statement, nil) == SQLITE_OK,
                  sqlite3_step(statement) == SQLITE_ROW,
                  let row = sqlite3_column_text(statement, 0) else { throw StorageError.invalid }
            _ = try run("CREATE TABLE kv(k TEXT PRIMARY KEY,v TEXT NOT NULL)")
            _ = try run("INSERT INTO kv VALUES('workspace',?)", [String(cString:row)])
        } else {
            _ = try run("CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY,v TEXT NOT NULL)")
        }
    }

    private func execute(_ json: String) throws -> String {
        guard let msg = try JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String:Any] else {
            throw StorageError.invalid
        }
        if let key = msg["get"] as? String {
            return try run("SELECT v FROM kv WHERE k=?", [key]).first ?? ""
        }
        guard let changes = msg["put"] as? [String:String] else { throw StorageError.invalid }
        _ = try run("BEGIN IMMEDIATE")
        do {
            for (key,value) in changes {
                _ = try run("INSERT OR REPLACE INTO kv VALUES(?,?)", [key,value])
            }
            if let keep = msg["keep"] as? [String] {
                let gallery = try run("SELECT k FROM kv WHERE k LIKE 'gallery-%'")
                for key in gallery where !keep.contains(key) {
                    _ = try run("DELETE FROM kv WHERE k=?", [key])
                }
            }
            _ = try run("COMMIT")
            return "ok"
        } catch {
            _ = try? run("ROLLBACK")
            throw error
        }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, message.webView?.url == home,
              let request = message.body as? String else { replyHandler(nil, "拒绝访问"); return }
        if request.hasPrefix("{\"exportPool\":"),
           let fields = try? JSONSerialization.jsonObject(with: Data(request.utf8)) as? [String:String],
           let text = fields["exportPool"] {
            let bytes = Data(text.utf8)
            guard bytes.count <= 4 * 1024 * 1024, let window = message.webView?.window else {
                replyHandler(nil, "无法导出任务池")
                return
            }
            let panel = NSSavePanel()
            panel.allowedContentTypes = [.json]
            panel.nameFieldStringValue = "Ws-To-Do-Tasks.json"
            panel.beginSheetModal(for: window) { response in
                guard response == .OK, let url = panel.url else {
                    replyHandler("cancel", nil)
                    return
                }
                do {
                    try bytes.write(to: url, options: .atomic)
                    replyHandler("ok", nil)
                } catch { replyHandler(nil, "无法导出任务池") }
            }
            return
        }
        queue.async {
            do {
                let result = try self.execute(request)
                DispatchQueue.main.async { replyHandler(result, nil) }
            } catch {
                DispatchQueue.main.async { replyHandler(nil, "无法读写本地数据") }
            }
        }
    }

    deinit { sqlite3_close(db) }
}

final class WsApp: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate {
    private var window: NSWindow!
    private var view: WKWebView!
    private let store = LocalStore()
    private var phase = "creating web view"
    private func trace(_ value: String) {
        phase = value
        if smokeTest { print("::notice::"+value) }
    }

    func applicationDidFinishLaunching(_ note: Notification) {
        let menu = NSMenu()
        for (title, items) in [
            ("Ws To-Do", [("退出 Ws To-Do", "terminate:", "q")]),
            ("编辑", [("撤销","undo:","z"),("剪切","cut:","x"),("复制","copy:","c"),
                     ("粘贴","paste:","v"),("全选","selectAll:","a")])
        ] {
            let item = NSMenuItem()
            let sub = NSMenu(title: title)
            for (name, action, key) in items {
                sub.addItem(withTitle:name, action:Selector(action), keyEquivalent:key)
            }
            menu.addItem(item)
            item.submenu = sub
        }
        NSApp.mainMenu = menu
        do { try store.open() } catch {
            if smokeTest { print("::error::Unable to open isolated SQLite store"); exit(2) }
            let alert = NSAlert()
            alert.messageText = "无法打开 Ws To-Do 本地数据库"
            alert.runModal()
            NSApp.terminate(nil)
            return
        }
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(BundlePages(), forURLScheme:"wstodo")
        config.websiteDataStore = .nonPersistent()
        config.userContentController.addScriptMessageHandler(store, contentWorld: .page, name: "store")
        view = WKWebView(frame: .zero, configuration: config)
        view.navigationDelegate = self
        view.uiDelegate = self
        window = NSWindow(contentRect:NSRect(x:0,y:0,width:1100,height:760),
                          styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false)
        window.minSize = NSSize(width:430,height:460)
        window.title = "Ws To-Do"
        window.contentView = view
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps:true)
        trace("starting bundle navigation")
        view.load(URLRequest(url:home))
        if smokeTest {
            DispatchQueue.main.asyncAfter(deadline:.now()+60) {
                print("::error::Startup timeout: \(self.phase)")
                exit(3)
            }
        }
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        trace("page loaded")
        guard smokeTest else { return }
        // Test the actual web view and reply bridge without touching user records.
        let check = """
        for (let i = 0; i < 100 && !document.querySelector('.hero'); i++) {
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        if (!document.querySelector('.hero')) return 'timeline unavailable';
        const text = exportSchedule(state, false);
        const decoded = readSchedule(JSON.parse(text));
        if (decoded.tasks.length !== state.tasks.length ||
            Object.keys(decoded.plans).length !== Object.keys(state.plans).length ||
            ['avatarCrop','gallery','theme','blur','background','accent'].some(k => k in decoded))
          return 'invalid schedule export';
        await storage({put:{workspace:'smoke'}});
        return (await storage({get:'workspace'})) === 'smoke' ? 'ok' : 'storage unavailable';
        """
        webView.callAsyncJavaScript(check, arguments: [:], in: nil, in: .page) { result in
            switch result {
            case .success(let value) where (value as? String) == "ok":
                print("Local timeline and SQLite round trip passed")
                exit(0)
            default:
                print("::error::WKWebView smoke test failed")
                exit(4)
            }
        }
    }
    func applicationDidBecomeActive(_ notification: Notification) {
        guard phase == "page loaded" else { return }
        view?.evaluateJavaScript("window.wsResume?.()",completionHandler:nil)
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication) -> Bool { true }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let local = action.request.url == home
        trace(local ? "accepted local navigation" : "rejected navigation")
        decisionHandler(local ? .allow : .cancel)
    }
    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) { trace("page committed") }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { fail(error) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { fail(error) }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if smokeTest { print("::error::Web content process terminated"); exit(5) }
        let alert = NSAlert()
        alert.messageText = "日程页面的 WebKit 进程已退出"
        alert.informativeText = "可重新加载本地页面。尚未保存的编辑可能丢失。"
        alert.addButton(withTitle: "重新加载")
        alert.addButton(withTitle: "退出")
        if alert.runModal() == .alertFirstButtonReturn {
            webView.load(URLRequest(url:home))
        } else {
            NSApp.terminate(nil)
        }
    }
    private func fail(_ error: Error) {
        if smokeTest { print("::error::Navigation failed: \(error)"); exit(6) }
        let alert = NSAlert(error:error)
        alert.runModal()
    }
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.beginSheetModal(for:window){ completionHandler($0 == .OK ? panel.urls : nil) }
    }
}

let app = NSApplication.shared
let delegate = WsApp()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
