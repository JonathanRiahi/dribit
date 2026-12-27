import Network
import SafariServices
import StoreKit
import UIKit
import UserNotifications
import WebKit

/// The whole app is one screen: the web app, edge to edge under the clock, with no browser bars.
/// Pages of the app stay here; any other link opens outside (WhatsApp, or a Safari sheet over the app).
final class WebViewController: UIViewController {
    private var webView: WKWebView!
    private let cover = LaunchCover()
    private var offline: OfflineView?
    private var pageShown = false
    private var chromeColor = AppConfig.brand
    private let network = NWPathMonitor()
    private var online = true
    private var patience: DispatchWorkItem?
    /// The page of an invitation link that opened the app (AppConfig.invitation), until the site answered with it.
    var invitation: URL?
    /// The phone closed the app by itself while it was in the background (SceneDelegate); false = the person closed it.
    var broughtBack = false

    override var preferredStatusBarStyle: UIStatusBarStyle {
        chromeColor.isLight ? .darkContent : .lightContent
    }

    #if DEBUG
    /// What became of a test's script (AppConfig.debugScript): "none", "waits", "sent", "ran", or "failed: ..." with the page's words.
    private var scriptNote = "none"
    /// A report a test's script wrote for the tests that drive the simulator (debug.sign). It is kept here, not in the
    /// page, so a reload of the page does not wipe it.
    fileprivate var testSign: String?
    private static let quietAnalytics = """
    (function () {
      var realFetch = window.fetch;
      window.fetch = function (input) {
        var url = String((input && input.url) || input);
        if (url.indexOf('posthog') >= 0) return Promise.resolve(new Response('{}', { status: 200 }));
        return realFetch.apply(this, arguments);
      };
      var realBeacon = navigator.sendBeacon;
      if (realBeacon) navigator.sendBeacon = function (url) {
        if (String(url).indexOf('posthog') >= 0) return true;
        return realBeacon.apply(this, arguments);
      };
    })();
    """
    #endif

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = chromeColor

        let configuration = WKWebViewConfiguration()
        // Only our own site (WKAppBoundDomains in Info.plist) may load as a page. This is also what lets the site keep
        // its offline copy inside the app, so it opens without internet after the first time.
        configuration.limitsNavigationsToAppBoundDomains = true
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        configuration.applicationNameForUserAgent = "Mobile/15E148 DribitApp/\(AppConfig.version)"
        let content = configuration.userContentController
        content.addUserScript(WKUserScript(source: Bridge.script(broughtBack: broughtBack), injectionTime: .atDocumentStart, forMainFrameOnly: true))
        content.addScriptMessageHandler(Bridge(owner: self), contentWorld: .page, name: "dribit")
        #if DEBUG
        // test builds never report usage: the build machine is not a person, and must not show up in the numbers
        content.addUserScript(WKUserScript(source: Self.quietAnalytics, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        #endif

        webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.backgroundColor = .clear
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.allowsLinkPreview = false
        webView.allowsBackForwardNavigationGestures = false
        #if DEBUG
        if #available(iOS 16.4, *) { webView.isInspectable = true }
        #endif
        webView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(webView)
        NSLayoutConstraint.activate([
            // below the clock, like the app installed from Safari; the bottom runs to the edge and the page keeps
            // clear of the home bar by itself
            webView.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            webView.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])

        cover.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(cover)
        NSLayoutConstraint.activate([
            cover.topAnchor.constraint(equalTo: view.topAnchor),
            cover.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            cover.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            cover.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])

        Reminders.shared.onOpen = { [weak self] in self?.emit("notification_open") }
        PhonePlaces.shared.onOpen = { [weak self] in self?.placeOpened() }

        network.pathUpdateHandler = { [weak self] path in
            let nowOnline = path.status == .satisfied
            DispatchQueue.main.async {
                guard let self = self else { return }
                let cameBack = nowOnline && !self.online
                self.online = nowOnline
                if cameBack && self.offline != nil { self.load() }
            }
        }
        network.start(queue: DispatchQueue(label: "dribit.network"))

        note("opened \(broughtBack ? "kept" : "closed")")
        #if DEBUG
        addScreenSign()
        #endif
        load()
    }

    #if DEBUG
    /// Test builds only: the tests that drive the simulator do not see the words of the page, so the name of the page's
    /// screen is written, for them alone, on an invisible sign: "home", "profile sheet" (a sheet is open), "lesson".
    private func addScreenSign() {
        let sign = UILabel(frame: CGRect(x: 0, y: 0, width: 8, height: 8))
        sign.textColor = .clear
        sign.isUserInteractionEnabled = false
        sign.isAccessibilityElement = true
        sign.accessibilityIdentifier = "screen-sign"
        sign.accessibilityLabel = "loading"
        view.addSubview(sign)
        let script = """
        (function () {
          if (window.__testSign) return String(window.__testSign); // a test's own script reports here (QuietTests)
          var tab = document.querySelector('nav [aria-current=page]');
          var name = document.querySelector('.player-top') ? 'lesson' : tab ? tab.getAttribute('data-to') : 'loading';
          return name + (document.querySelector('#sheet') ? ' sheet' : '');
        })()
        """
        Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self, weak sign] timer in
            guard let self = self, let sign = sign else { timer.invalidate(); return }
            sign.accessibilityValue = "\(Opening.signs), script \(self.scriptNote) (\(AppConfig.debugScriptNote))"
            if let said = self.testSign { sign.accessibilityLabel = said; return }
            self.webView.evaluateJavaScript(script) { value, _ in sign.accessibilityLabel = (value as? String) ?? "loading" }
        }
    }
    #endif

    /// The person tapped an invitation link while the app was open: its page takes over. What they were doing is kept
    /// by the web app itself when its page goes away.
    func openInvitation(_ page: URL) {
        invitation = page
        guard isViewLoaded else { return } // viewDidLoad loads it
        if presentedViewController != nil { dismiss(animated: false) }
        load()
    }

    /// The widget or the icon's menu was tapped. A page that is on screen is told now; one that is still loading asks by
    /// itself what opened the app (launch.info).
    private func placeOpened() {
        guard isViewLoaded else { return }
        if presentedViewController != nil { dismiss(animated: false) }
        emit("place_open")
    }

    deinit {
        network.cancel()
    }

    // MARK: Loading

    private func load() {
        let address = invitation ?? AppConfig.startURL
        var request = URLRequest(url: address)
        request.timeoutInterval = 20
        note("load \(address.absoluteString)")
        webView.load(request)
        // the real wait starts when the site is asked (see "asked the site" below); this one is for a load that never starts
        waitForPage(25)
    }

    /// A connection that neither opens nor fails (weak reception, a Wi-Fi sign-in page) must not leave the logo on for
    /// a minute: when the wait runs out with no page, the "no connection" screen comes up. The page keeps loading
    /// behind it, and takes over if it arrives.
    fileprivate func waitForPage(_ seconds: TimeInterval) {
        patience?.cancel()
        let wait = DispatchWorkItem { [weak self] in
            guard let self = self, !self.pageShown else { return }
            self.note("still no page after \(Int(seconds)) seconds")
            self.showOffline()
        }
        patience = wait
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: wait)
    }

    /// Test builds write what happens to the log, where the build workflow reads it.
    fileprivate func note(_ text: String) {
        #if DEBUG
        NSLog("DRIBIT-APP %@", text)
        #endif
    }

    func appBecameActive() {
        guard isViewLoaded else { return }
        if offline != nil || webView.url == nil { load() }
    }

    /// The page is on screen: the opening cover fades away.
    fileprivate func pageReady() {
        guard !pageShown else { return }
        pageShown = true
        patience?.cancel()
        note("page ready")
        hideOffline()
        if cover.superview != nil {
            UIView.animate(withDuration: 0.25, animations: { self.cover.alpha = 0 }, completion: { _ in
                self.cover.removeFromSuperview()
            })
        }
        #if DEBUG
        if let script = AppConfig.debugScript {
            scriptNote = "waits"
            DispatchQueue.main.asyncAfter(deadline: .now() + 4) {
                self.scriptNote = "sent"
                self.webView.evaluateJavaScript(script) { _, error in
                    guard let error = error as NSError? else { self.scriptNote = "ran"; return }
                    // a script that ends on a promise is answered with "result of an unsupported type" (WKError 5): it ran all the same
                    let said = (error.userInfo["WKJavaScriptExceptionMessage"] as? String) ?? error.localizedDescription
                    self.scriptNote = error.code == 5 ? "ran" : "failed: \(said)"
                }
            }
        }
        #endif
    }

    private func showOffline() {
        patience?.cancel()
        guard offline == nil else { return }
        note("no connection screen")
        let panel = OfflineView()
        panel.onRetry = { [weak self] in self?.load() }
        panel.translatesAutoresizingMaskIntoConstraints = false
        if cover.superview === view { view.insertSubview(panel, belowSubview: cover) } else { view.addSubview(panel) }
        NSLayoutConstraint.activate([
            panel.topAnchor.constraint(equalTo: view.topAnchor),
            panel.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            panel.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            panel.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])
        offline = panel
        setChrome(AppConfig.brand)
        cover.alpha = 0
    }

    private func hideOffline() {
        offline?.removeFromSuperview()
        offline = nil
    }

    private func failed(_ error: Error) {
        let code = (error as NSError).code
        note("failed \((error as NSError).domain) \(code)")
        if code == NSURLErrorCancelled || code == 102 { return } // 102: a link we chose to open outside
        showOffline()
    }

    // MARK: What the page asks for

    fileprivate func setChrome(_ color: UIColor) {
        chromeColor = color
        UIView.animate(withDuration: 0.2) {
            self.view.backgroundColor = color
            self.setNeedsStatusBarAppearanceUpdate()
        }
    }

    fileprivate func emit(_ type: String) {
        guard pageShown else { return }
        webView.evaluateJavaScript("window.DribitNative && window.DribitNative._emit('\(type)')", completionHandler: nil)
    }

    fileprivate func share(text: String, url: String, done: @escaping (Bool) -> Void) {
        var items: [Any] = []
        if !text.isEmpty { items.append(text) }
        if let link = URL(string: url), !url.isEmpty { items.append(link) }
        guard !items.isEmpty else { done(false); return }
        let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
        sheet.completionWithItemsHandler = { _, completed, _, _ in done(completed) }
        sheet.popoverPresentationController?.sourceView = view
        sheet.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.maxY - 80, width: 1, height: 1)
        topController().present(sheet, animated: true)
    }

    fileprivate func requestReview() {
        guard let scene = view.window?.windowScene else { return }
        if #available(iOS 16.0, *) {
            AppStore.requestReview(in: scene)
        } else {
            SKStoreReviewController.requestReview(in: scene)
        }
    }

    fileprivate func openSettings() {
        if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
    }

    /// A link that is not a page of the app: WhatsApp and other installed apps open directly, a web page opens in a
    /// Safari sheet over the app, so "Done" brings the person straight back to the lesson.
    fileprivate func openOutside(_ url: URL) {
        guard let scheme = url.scheme?.lowercased() else { return }
        if scheme == "http" || scheme == "https" {
            UIApplication.shared.open(url, options: [.universalLinksOnly: true]) { [weak self] opened in
                if !opened { self?.showInSafari(url) }
            }
        } else if ["tel", "mailto", "sms", "whatsapp"].contains(scheme) {
            UIApplication.shared.open(url)
        }
    }

    private func showInSafari(_ url: URL) {
        let safari = SFSafariViewController(url: url)
        safari.preferredControlTintColor = AppConfig.brand
        topController().present(safari, animated: true)
    }

    private func topController() -> UIViewController {
        var top: UIViewController = self
        while let next = top.presentedViewController, !next.isBeingDismissed { top = next }
        return top
    }
}

// MARK: - Navigation

extension WebViewController: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else { decisionHandler(.cancel); return }
        // frames inside the page (none today) load as the page decides
        if let frame = navigationAction.targetFrame, !frame.isMainFrame { decisionHandler(.allow); return }
        if url.scheme?.lowercased() == "about" { decisionHandler(.allow); return }
        if navigationAction.targetFrame != nil && AppConfig.isAppPage(url) { decisionHandler(.allow); return }
        // a link that asks for a new window, or leads away from the app
        decisionHandler(.cancel)
        if navigationAction.targetFrame == nil && AppConfig.isAppPage(url) { webView.load(navigationAction.request) } else { openOutside(url) }
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        note("asked the site")
        // 15 seconds for an answer, counted from here, so a phone that is slow to start is not taken for a bad connection
        if !pageShown && offline == nil { waitForPage(15) }
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        note("the site answered")
        // this visit is on its way: a later load (after a lost connection) starts from the ordinary first page
        if let page = invitation, webView.url?.query == page.query { invitation = nil }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        note("finished \(webView.url?.absoluteString ?? "(no address)")")
        // only a page of the app counts: an empty page left behind by a failed load must not hide the "no connection" screen
        if let url = webView.url, AppConfig.isAppPage(url) { pageReady() }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        failed(error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if !pageShown { failed(error) }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        // iOS closed the page to free memory while the app was in the background
        pageShown = false
        if webView.url != nil { webView.reload() } else { load() }
    }
}

// MARK: - Windows and dialogs the page opens

extension WebViewController: WKUIDelegate {
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url {
            if AppConfig.isAppPage(url) { webView.load(navigationAction.request) } else { openOutside(url) }
        }
        return nil
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "אישור", style: .default) { _ in completionHandler() })
        topController().present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "ביטול", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "אישור", style: .default) { _ in completionHandler(true) })
        topController().present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let alert = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        alert.addTextField { $0.text = defaultText }
        alert.addAction(UIAlertAction(title: "ביטול", style: .cancel) { _ in completionHandler(nil) })
        alert.addAction(UIAlertAction(title: "אישור", style: .default) { _ in completionHandler(alert.textFields?.first?.text) })
        topController().present(alert, animated: true)
    }
}

// MARK: - The bridge: what the page can ask the phone

/// Receives `DribitNative.call(cmd, args)` from the page (see bridge.js) and answers it.
final class Bridge: NSObject, WKScriptMessageHandlerWithReply {
    private weak var owner: WebViewController?

    init(owner: WebViewController) {
        self.owner = owner
    }

    /// bridge.js with the app's version filled in, and how this opening of the app came about.
    static func script(broughtBack: Bool) -> String {
        guard let url = Bundle.main.url(forResource: "bridge", withExtension: "js"),
              let source = try? String(contentsOf: url, encoding: .utf8) else { return "" }
        return source
            .replacingOccurrences(of: "%VERSION%", with: AppConfig.version)
            .replacingOccurrences(of: "%BUILD%", with: AppConfig.build)
            .replacingOccurrences(of: "%OS%", with: UIDevice.current.systemVersion)
            .replacingOccurrences(of: "%OPENING%", with: UUID().uuidString)
            .replacingOccurrences(of: "%HOW%", with: broughtBack ? "kept" : "closed")
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        // only the app's own page may talk to the phone
        guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.host.lowercased() == AppConfig.host.lowercased(),
              let body = message.body as? [String: Any], let cmd = body["cmd"] as? String else {
            replyHandler(nil, "not allowed")
            return
        }
        let args = (body["args"] as? [String: Any]) ?? [:]
        let text: (String) -> String = { (args[$0] as? String) ?? "" }

        switch cmd {
        case "ready":
            owner?.pageReady()
            replyHandler(true, nil)
        case "chrome":
            let part: (String) -> CGFloat = { CGFloat((args[$0] as? NSNumber)?.doubleValue ?? 0) / 255 }
            owner?.setChrome(UIColor(red: part("r"), green: part("g"), blue: part("b"), alpha: 1))
            replyHandler(true, nil)
        case "notifications.status":
            Reminders.shared.status { replyHandler($0, nil) }
        case "notifications.request":
            Reminders.shared.request { replyHandler($0, nil) }
        case "notifications.quiet": // 1.0.2: the quiet permission, with no question on screen (Reminders.quiet)
            Reminders.shared.quiet { replyHandler($0, nil) }
        case "notifications.schedule":
            let items = (args["items"] as? [[String: Any]]) ?? []
            Reminders.shared.schedule(items) { replyHandler(["scheduled": $0], nil) }
        case "notifications.cancel":
            Reminders.shared.cancelAll()
            replyHandler(true, nil)
        case "notifications.pending":
            Reminders.shared.pending { replyHandler(["items": $0], nil) }
        case "launch.info":
            let opened: Any = Reminders.shared.takeOpened() ?? NSNull()
            let place: Any = PhonePlaces.shared.takeOpened() ?? NSNull()
            replyHandler(["notification": opened, "place": place], nil)
        case "widget.set": // 1.0.2: what the streak widget shows for the next two weeks
            PhonePlaces.shared.setWidget(text("data")) { replyHandler($0, nil) }
        case "shortcuts.set": // 1.0.2: the menu of a long press on the app's icon
            PhonePlaces.shared.setShortcuts((args["items"] as? [[String: Any]]) ?? [])
            replyHandler(true, nil)
        case "ads.attribution": // 1.0.1: did the install come from an Apple Ads ad (see Attribution.swift)
            Attribution.fetch { replyHandler($0, nil) }
        case "haptic":
            Haptics.play(text("type"))
            replyHandler(true, nil)
        case "share":
            guard let owner = owner else { replyHandler(["completed": false], nil); return }
            owner.share(text: text("text"), url: text("url")) { replyHandler(["completed": $0], nil) }
        case "open":
            if let url = URL(string: text("url")) { owner?.openOutside(url) }
            replyHandler(true, nil)
        case "settings.open":
            owner?.openSettings()
            replyHandler(true, nil)
        case "review.request":
            owner?.requestReview()
            replyHandler(true, nil)
        #if DEBUG
        case "debug.log": // test builds: the build workflow reads these lines from the simulator
            NSLog("DRIBIT-TEST %@", text("text"))
            replyHandler(true, nil)
        case "debug.sign": // test builds: a test's script writes its report on the screen sign (WebViewController.testSign)
            owner?.testSign = text("text")
            replyHandler(true, nil)
        case "debug.provisional": // test builds: quiet permission with no question, so the workflow can check real planning
            UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .provisional]) { granted, _ in
                DispatchQueue.main.async { replyHandler(["granted": granted], nil) }
            }
        #endif
        default:
            replyHandler(nil, "unknown command: \(cmd)")
        }
    }
}

/// A tap you can feel: right and wrong answers, a finished lesson, a new level.
enum Haptics {
    static func play(_ type: String) {
        switch type {
        case "success": UINotificationFeedbackGenerator().notificationOccurred(.success)
        case "warning": UINotificationFeedbackGenerator().notificationOccurred(.warning)
        case "error": UINotificationFeedbackGenerator().notificationOccurred(.error)
        case "selection": UISelectionFeedbackGenerator().selectionChanged()
        case "medium": UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        case "heavy": UIImpactFeedbackGenerator(style: .heavy).impactOccurred()
        default: UIImpactFeedbackGenerator(style: .light).impactOccurred()
        }
    }
}
