import UIKit

/// What the app shows and where. The values come from Info.plist, which takes them from the settings at the top of
/// project.yml, so a rename or a move of the site is one edit there.
enum AppConfig {
    private static func info(_ key: String) -> String {
        (Bundle.main.object(forInfoDictionaryKey: key) as? String) ?? ""
    }

    static let host: String = info("DribitHost")
    static let pathPrefix: String = info("DribitPathPrefix")
    static let version: String = info("CFBundleShortVersionString")
    static let build: String = info("CFBundleVersion")

    static let startURL: URL = {
        #if DEBUG
        if let override = debugArgument("-dribitURL"), let url = URL(string: override) { return url }
        #endif
        return URL(string: info("DribitStartURL")) ?? URL(string: "https://\(host)\(pathPrefix)")!
    }()

    /// The green of the logo and the opening screen (#0E6E58).
    static let brand = UIColor(red: 14 / 255, green: 110 / 255, blue: 88 / 255, alpha: 1)

    /// A page of the app itself (it stays inside); anything else opens outside the app.
    static func isAppPage(_ url: URL) -> Bool {
        guard let scheme = url.scheme?.lowercased(), url.host?.lowercased() == host.lowercased() else { return false }
        #if DEBUG
        // test builds can show the site from the build machine itself (http://localhost), to try a change before it is live
        guard scheme == "https" || (scheme == "http" && host == "localhost") else { return false }
        #else
        guard scheme == "https" else { return false }
        #endif
        let path = url.path.isEmpty ? "/" : url.path
        let prefix = pathPrefix.hasSuffix("/") ? String(pathPrefix.dropLast()) : pathPrefix
        return path == prefix || path.hasPrefix(prefix + "/")
    }

    /// 1.0.2: an invitation link (dribit.app/g/ or /i/, and the older dribit.app/app/?ref=share) as the address of the
    /// app's own page with the same codes. nil for any other link, or one without a proper code: the app then just opens.
    static func invitation(_ link: URL?) -> URL? {
        guard let link = link, link.host?.lowercased() == "dribit.app",
              let given = URLComponents(url: link, resolvingAgainstBaseURL: false)?.queryItems,
              var page = URLComponents(url: startURL, resolvingAgainstBaseURL: false) else { return nil }
        let codes: [URLQueryItem] = ["g", "r"].compactMap { name in
            guard let code = given.first(where: { $0.name == name })?.value?.uppercased(),
                  code.range(of: "^[A-Z0-9]{4,8}$", options: .regularExpression) != nil else { return nil }
            return URLQueryItem(name: name, value: code)
        }
        guard !codes.isEmpty else { return nil }
        // "tap" makes every tap a new address: the web app takes the same address twice in a row for a reload and skips it
        page.queryItems = (page.queryItems ?? []) + [URLQueryItem(name: "ref", value: "share")] + codes
            + [URLQueryItem(name: "tap", value: String(Int(Date().timeIntervalSince1970)))]
        return page.url
    }

    #if DEBUG
    /// Test builds only: `-dribitURL <address>` and `-dribitJS <script>` on the launch line let the build workflow open a
    /// given screen in the simulator and take a picture of it.
    static func debugArgument(_ name: String) -> String? {
        let args = ProcessInfo.processInfo.arguments
        guard let i = args.firstIndex(of: name), i + 1 < args.count else { return nil }
        return args[i + 1]
    }

    /// A script for the page to run once it is up (WebViewController.pageReady). `simctl launch` hands it over as it is
    /// (`-dribitJS`). The tests that drive the simulator pack it in base64, on the launch line (`-dribitJS64`) and in the
    /// environment (DRIBIT_JS64): handed over as it is from there, a script of several lines never reached the page
    /// (27.12.2026, the first run of QuietTests).
    static var debugScript: String? {
        if let plain = debugArgument("-dribitJS") { return plain }
        guard let packed = debugArgument("-dribitJS64") ?? ProcessInfo.processInfo.environment["DRIBIT_JS64"],
              let data = Data(base64Encoded: packed) else { return nil }
        return String(data: data, encoding: .utf8)
    }

    /// For the sign the tests read: what of a test's script reached the app (-1 = nothing came that way).
    static var debugScriptNote: String {
        let plain = debugArgument("-dribitJS")?.count ?? -1
        let line = debugArgument("-dribitJS64")?.count ?? -1
        let env = ProcessInfo.processInfo.environment["DRIBIT_JS64"]?.count ?? -1
        return "launch words \(ProcessInfo.processInfo.arguments.count), plain \(plain), packed on the line \(line), packed in the environment \(env), script \(debugScript?.count ?? -1)"
    }
    #endif
}

extension UIColor {
    /// True for a light colour, where the clock and battery should be dark.
    var isLight: Bool {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        guard getRed(&r, green: &g, blue: &b, alpha: &a) else { return true }
        return (0.299 * r + 0.587 * g + 0.114 * b) > 0.6
    }
}
