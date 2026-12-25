import SwiftUI
import UIKit

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: windowScene)
        window.backgroundColor = AppConfig.brand
        let screen = WebViewController()
        screen.broughtBack = session.stateRestorationActivity != nil
        // the app was closed and an invitation link opened it
        screen.invitation = AppConfig.invitation(link(connectionOptions.userActivities, connectionOptions.urlContexts))
        // the app was closed and the widget or the icon's menu opened it: kept until the page asks
        connectionOptions.urlContexts.forEach { PhonePlaces.shared.open($0.url) }
        PhonePlaces.shared.open(connectionOptions.shortcutItem)
        #if DEBUG
        if let look = AppConfig.debugArgument("-dribitWidgets") {
            window.rootViewController = UIHostingController(rootView: WidgetPreview(dark: look == "dark"))
            window.makeKeyAndVisible()
            self.window = window
            return
        }
        if let given = AppConfig.debugArgument("-dribitPlace") { PhonePlaces.shared.open(URL(string: given)) }
        if let given = AppConfig.debugArgument("-dribitLink") { screen.invitation = AppConfig.invitation(URL(string: given)) }
        #endif
        window.rootViewController = screen
        window.makeKeyAndVisible()
        self.window = window
    }

    /// A tap on an invitation link while the app is already running.
    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        open(link([userActivity], []))
    }

    /// The same, from the strip Safari shows at the top of the invitation page (apple-itunes-app, app-argument), or a tap
    /// on the widget.
    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        if URLContexts.contains(where: { PhonePlaces.shared.open($0.url) }) { return }
        open(link([], URLContexts))
    }

    /// A line of the icon's menu, while the app is already running.
    func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem,
                     completionHandler: @escaping (Bool) -> Void) {
        PhonePlaces.shared.open(shortcutItem)
        completionHandler(true)
    }

    private func link(_ activities: Set<NSUserActivity>, _ contexts: Set<UIOpenURLContext>) -> URL? {
        activities.first { $0.activityType == NSUserActivityTypeBrowsingWeb }?.webpageURL ?? contexts.first?.url
    }

    private func open(_ url: URL?) {
        guard let page = AppConfig.invitation(url) else { return }
        (window?.rootViewController as? WebViewController)?.openInvitation(page)
    }

    /// Asked for each time the app goes to the background. iOS keeps it while it is the one closing the app to free
    /// memory, and deletes it when the person closes the app's window. So finding it on the next open means the person
    /// never closed the app, and the page goes back to where they were; without it the page starts on home. What the
    /// screen was is kept by the page itself.
    func stateRestorationActivity(for scene: UIScene) -> NSUserActivity? {
        let activity = NSUserActivity(activityType: "com.dribit.app.open")
        activity.isEligibleForSearch = false
        activity.isEligibleForHandoff = false
        activity.addUserInfoEntries(from: ["open": true])
        return activity
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        Reminders.shared.clearDelivered()
        (window?.rootViewController as? WebViewController)?.appBecameActive()
    }
}
