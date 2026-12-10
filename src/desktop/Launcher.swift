import Cocoa
import WebKit
import Darwin

final class DesktopApp: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    private var window: NSWindow!
    private var browser: WKWebView!
    private var backend: Process?
    private let control = Pipe()
    private let output = Pipe()
    private var home: URL?
    private var stopping = false
    private var instanceLock: Int32 = -1
    private let smoke = CommandLine.arguments.contains("--smoke-test")

    func applicationDidFinishLaunching(_ notification: Notification) {
        do {
            let bundle = Bundle.main.bundleURL
            guard !bundle.path.contains("/AppTranslocation/") else {
                throw NSError(domain: "FZZC", code: 1, userInfo: [NSLocalizedDescriptionKey: "请先将应用移到有写权限的固定文件夹，再从 Finder 打开。"])
            }
            let storage = bundle.deletingLastPathComponent().appendingPathComponent(".zcformat", isDirectory: true)
            let files = FileManager.default
            try files.createDirectory(at: storage, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
            for name in ["data", "cache", "logs"] {
                try files.createDirectory(at: storage.appendingPathComponent(name), withIntermediateDirectories: true)
            }
            instanceLock = Darwin.open(storage.appendingPathComponent("instance.lock").path, O_CREAT | O_RDWR, 0o600)
            guard instanceLock >= 0 && flock(instanceLock, LOCK_EX | LOCK_NB) == 0 else {
                throw NSError(domain: "FZZC", code: 2, userInfo: [NSLocalizedDescriptionKey: "这个目录已有桌面版窗口正在使用。"])
            }
            let configuration = WKWebViewConfiguration()
            configuration.websiteDataStore = .nonPersistent()
            browser = WKWebView(frame: .zero, configuration: configuration)
            browser.navigationDelegate = self
            browser.uiDelegate = self
            window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 880), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
            window.title = "至诚论文格式助手"
            window.minSize = NSSize(width: 620, height: 460)
            window.contentView = browser
            window.delegate = self
            window.center()
            window.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
            createMenu()
            try startBackend(storage: storage)
            DispatchQueue.main.asyncAfter(deadline: .now() + 30) { [weak self] in
                if let self = self, self.home == nil && !self.stopping { self.fail("等待本地服务启动超时。") }
            }
        } catch {
            fail("无法启动应用。请确认应用所在文件夹可写。\n" + error.localizedDescription)
        }
    }

    private func createMenu() {
        let menu = NSMenu()
        let appItem = NSMenuItem()
        menu.addItem(appItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "退出至诚论文格式助手", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = appMenu
        let editItem = NSMenuItem()
        menu.addItem(editItem)
        let edit = NSMenu(title: "编辑")
        for (title, action, key) in [("撤销", "undo:", "z"), ("剪切", "cut:", "x"), ("复制", "copy:", "c"), ("粘贴", "paste:", "v"), ("全选", "selectAll:", "a")] {
            edit.addItem(withTitle: title, action: Selector(action), keyEquivalent: key)
        }
        editItem.submenu = edit
        NSApp.mainMenu = menu
    }

    private func startBackend(storage: URL) throws {
        let runtime = Bundle.main.resourceURL!.appendingPathComponent("runtime", isDirectory: true)
        let process = Process()
        process.executableURL = runtime.appendingPathComponent("python/bin/python3.11")
        process.arguments = ["-I", "-B", runtime.appendingPathComponent("backend.py").path]
        process.currentDirectoryURL = runtime
        var env = ProcessInfo.processInfo.environment
        env["FZZC_PAPERFORMAT_ROOT"] = runtime.path
        env["FZZC_PAPERFORMAT_STORAGE_DIR"] = storage.path
        env["FZZC_PAPERFORMAT_DATA_DIR"] = env["FZZC_PAPERFORMAT_DATA_DIR"] ?? env["AIBASE_DATA_DIR"] ?? storage.appendingPathComponent("data").path
        env["FZZC_PAPERFORMAT_CORS_ORIGINS"] = ""
        env["FZZC_PAPERFORMAT_API_PORT"] = "0"
        for key in ["TMPDIR", "TMP", "TEMP"] { env[key] = storage.appendingPathComponent("cache").path }
        process.environment = env
        process.standardInput = control
        process.standardOutput = output
        let errorLog = storage.appendingPathComponent("logs/backend.stderr.log")
        if !FileManager.default.fileExists(atPath: errorLog.path) { FileManager.default.createFile(atPath: errorLog.path, contents: nil) }
        let errors = try FileHandle(forWritingTo: errorLog)
        errors.seekToEndOfFile()
        process.standardError = errors
        process.terminationHandler = { [weak self] _ in
            DispatchQueue.main.async {
                guard let self = self, !self.stopping else { return }
                self.fail("本地服务已退出，请查看 .zcformat/logs 中的日志。")
            }
        }
        backend = process
        try process.run()
        control.fileHandleForWriting.write(Data("start\n".utf8))
        DispatchQueue.global().async { [weak self] in
            guard let self = self else { return }
            var bytes = Data()
            // Read through the newline while the service keeps stdout open.
            while bytes.count < 6, let chunk = try? self.output.fileHandleForReading.read(upToCount: 1), !chunk.isEmpty {
                bytes.append(chunk)
                if bytes.contains(10) { break }
            }
            guard bytes.last == 10,
                  let line = String(data: bytes, encoding: .utf8)?.split(separator: "\n").first,
                  let port = Int(line), (1...65535).contains(port),
                  let url = URL(string: "http://127.0.0.1:\(port)/") else { return }
            self.waitForHealth(url: url, remaining: 60)
        }
    }

    private func waitForHealth(url: URL, remaining: Int) {
        guard remaining > 0 else { return }
        var request = URLRequest(url: url.appendingPathComponent("api/health"))
        request.timeoutInterval = 1
        let configuration = URLSessionConfiguration.ephemeral
        configuration.connectionProxyDictionary = [:]
        let session = URLSession(configuration: configuration)
        session.dataTask(with: request) { [weak self] _, response, _ in
            session.finishTasksAndInvalidate()
            guard let self = self else { return }
            if (response as? HTTPURLResponse)?.statusCode == 200 {
                DispatchQueue.main.async {
                    guard !self.stopping else { return }
                    self.home = url
                    self.browser.load(URLRequest(url: url))
                    if self.smoke { DispatchQueue.main.asyncAfter(deadline: .now() + 25) { if !self.stopping { self.fail("页面加载超时。") } } }
                }
            } else {
                DispatchQueue.global().asyncAfter(deadline: .now() + 0.2) { self.waitForHealth(url: url, remaining: remaining - 1) }
            }
        }.resume()
    }

    private func isLocal(_ url: URL) -> Bool {
        return url.scheme == home?.scheme && url.host == home?.host && url.port == home?.port
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else { decisionHandler(.cancel); return }
        if isLocal(url) || url.absoluteString == "about:blank" {
            decisionHandler(navigationAction.shouldPerformDownload ? .download : .allow)
        } else {
            if navigationAction.navigationType == .linkActivated && ["http", "https"].contains(url.scheme ?? "") { NSWorkspace.shared.open(url) }
            decisionHandler(.cancel)
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        let disposition = (navigationResponse.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition") ?? ""
        decisionHandler(!navigationResponse.canShowMIMEType || disposition.lowercased().hasPrefix("attachment") ? .download : .allow)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = (suggestedFilename as NSString).lastPathComponent
        panel.beginSheetModal(for: window) { result in completionHandler(result == .OK ? panel.url : nil) }
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        if (error as NSError).code != NSURLErrorCancelled { showAlert("下载未完成：" + error.localizedDescription) }
    }

    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.allowedFileTypes = ["doc", "docx"]
        panel.beginSheetModal(for: window) { result in completionHandler(result == .OK ? panel.urls : nil) }
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url, isLocal(url) { webView.load(navigationAction.request) }
        return nil
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard smoke, let url = webView.url, isLocal(url) else { return }
        checkRendering()
    }

    private func checkRendering() {
        guard !stopping else { return }
        browser.evaluateJavaScript("document.getElementById('app')?.textContent.length ?? 0") { value, error in
            if let error = error { self.fail("页面检查失败：" + error.localizedDescription); return }
            if let count = value as? Int, count > 0 {
                print("Desktop WebKit loaded the React application.")
                NSApp.terminate(nil)
            } else {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { self.checkRendering() }
            }
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ notification: Notification) {
        stopping = true
        try? control.fileHandleForWriting.close()
        if let process = backend, process.isRunning {
            for _ in 0..<30 { if !process.isRunning { break }; Thread.sleep(forTimeInterval: 0.1) }
            if process.isRunning { process.terminate() }
        }
        if instanceLock >= 0 { flock(instanceLock, LOCK_UN); Darwin.close(instanceLock) }
    }

    private func showAlert(_ message: String) {
        let alert = NSAlert()
        alert.messageText = "至诚论文格式助手"
        alert.informativeText = message
        alert.runModal()
    }
    private func fail(_ message: String) {
        if smoke {
            fputs(message + "\n", stderr)
            applicationWillTerminate(Notification(name: NSApplication.willTerminateNotification))
            exit(1)
        }
        showAlert(message)
        NSApp.terminate(nil)
    }
}

func runCLI(_ arguments: [String]) -> Int32 {
    do {
        let runtime = Bundle.main.resourceURL!.appendingPathComponent("runtime", isDirectory: true)
        let storage = Bundle.main.bundleURL.deletingLastPathComponent().appendingPathComponent(".zcformat", isDirectory: true)
        try FileManager.default.createDirectory(at: storage.appendingPathComponent("cache"), withIntermediateDirectories: true)
        let process = Process()
        process.executableURL = runtime.appendingPathComponent("python/bin/python3.11")
        process.arguments = ["-I", "-B", runtime.appendingPathComponent("backend.py").path, "--cli"] + arguments
        var env = ProcessInfo.processInfo.environment
        env["FZZC_PAPERFORMAT_ROOT"] = runtime.path
        env["FZZC_PAPERFORMAT_STORAGE_DIR"] = storage.path
        env["FZZC_PAPERFORMAT_DATA_DIR"] = env["FZZC_PAPERFORMAT_DATA_DIR"] ?? storage.appendingPathComponent("data").path
        for key in ["TMPDIR", "TMP", "TEMP"] { env[key] = storage.appendingPathComponent("cache").path }
        process.environment = env
        process.standardInput = FileHandle.standardInput
        process.standardOutput = FileHandle.standardOutput
        process.standardError = FileHandle.standardError
        try process.run()
        process.waitUntilExit()
        return process.terminationStatus
    } catch {
        let message: [String: Any] = ["schema_version": 1, "error": ["code": "launcher_failed", "message": error.localizedDescription]]
        if let data = try? JSONSerialization.data(withJSONObject: message) {
            FileHandle.standardOutput.write(data + Data("\n".utf8))
        }
        return 3
    }
}

let cliArguments = Array(CommandLine.arguments.dropFirst())
if !cliArguments.isEmpty && cliArguments[0] != "--smoke-test" && !cliArguments[0].hasPrefix("-psn_") {
    exit(runCLI(cliArguments[0] == "--cli" ? Array(cliArguments.dropFirst()) : cliArguments))
}
let application = NSApplication.shared
application.setActivationPolicy(.regular)
let delegate = DesktopApp()
application.delegate = delegate
application.run()
