import UIKit
import WidgetKit

/// The app's places outside the app: the streak widget, and the menu of a long press on the icon. The page fills both
/// (phoneSync in app.js); a tap on either is kept here until the page asks what opened it (`launch.info`).
final class PhonePlaces {
    static let shared = PhonePlaces()
    static let widgetScheme = "dribit-widget"

    /// Called when a tap arrives, so a page that is already open can be told.
    var onOpen: (() -> Void)?
    private var opened: [String: String]?

    private init() {
        // the keychain outlives the app: whoever deleted it and installs again starts with no old streak on the widget
        let key = "dribit.places.started"
        if !UserDefaults.standard.bool(forKey: key) {
            StreakStore.clear()
            UserDefaults.standard.set(true, forKey: key)
        }
    }

    // MARK: From the page

    /// Keeps the widget's plan and answers which widgets are on this phone's screens.
    func setWidget(_ json: String, done: @escaping ([String: Any]) -> Void) {
        let problem = StreakStore.write(json)
        #if DEBUG
        NSLog("DRIBIT-APP widget plan %@", problem.map { "refused \($0)" } ?? "kept, streak \(StreakStore.read()?.days.first?.n ?? -1)")
        #endif
        WidgetCenter.shared.reloadAllTimelines()
        WidgetCenter.shared.getCurrentConfigurations { result in
            var kinds = Set<String>()
            if case .success(let widgets) = result {
                for widget in widgets {
                    switch widget.family {
                    case .systemSmall: kinds.insert("small")
                    case .systemMedium: kinds.insert("medium")
                    default: kinds.insert("lock")
                    }
                }
            }
            DispatchQueue.main.async { done(["kept": problem == nil, "widgets": kinds.sorted()]) }
        }
    }

    func setShortcuts(_ items: [[String: Any]]) {
        UIApplication.shared.shortcutItems = items.prefix(4).compactMap { item in
            guard let id = item["id"] as? String, Self.known.contains(id), let title = item["title"] as? String, !title.isEmpty else { return nil }
            let sub = (item["sub"] as? String) ?? ""
            let icon = (item["icon"] as? String).map { UIApplicationShortcutIcon(systemImageName: $0) }
            return UIApplicationShortcutItem(type: id, localizedTitle: title, localizedSubtitle: sub.isEmpty ? nil : sub, icon: icon, userInfo: nil)
        }
        #if DEBUG
        NSLog("DRIBIT-APP icon menu %@", (UIApplication.shared.shortcutItems ?? []).map { $0.localizedTitle }.joined(separator: " | "))
        #endif
    }

    // MARK: From the phone

    private static let known: Set<String> = ["next", "left"]

    /// True when the address is the widget's own (a tap on it).
    @discardableResult
    func open(_ url: URL?) -> Bool {
        guard let url = url, url.scheme == Self.widgetScheme else { return false }
        open(url.host ?? "", from: "widget")
        return true
    }

    func open(_ shortcut: UIApplicationShortcutItem?) {
        if let shortcut = shortcut { open(shortcut.type, from: "shortcut") }
    }

    private func open(_ what: String, from: String) {
        guard Self.known.contains(what) else { return }
        opened = ["what": what, "from": from]
        onOpen?()
    }

    /// The tap that opened the app, once.
    func takeOpened() -> [String: String]? {
        defer { opened = nil }
        return opened
    }
}
