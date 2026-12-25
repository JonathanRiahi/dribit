import UIKit

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: windowScene)
        window.backgroundColor = AppConfig.brand
        let screen = WebViewController()
        // the app was closed and an invitation link opened it
        screen.invitation = AppConfig.invitation(link(connectionOptions.userActivities, connectionOptions.urlContexts))
        #if DEBUG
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

    /// The same, from the strip Safari shows at the top of the invitation page (apple-itunes-app, app-argument).
    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        open(link([], URLContexts))
    }

    private func link(_ activities: Set<NSUserActivity>, _ contexts: Set<UIOpenURLContext>) -> URL? {
        activities.first { $0.activityType == NSUserActivityTypeBrowsingWeb }?.webpageURL ?? contexts.first?.url
    }

    private func open(_ url: URL?) {
        guard let page = AppConfig.invitation(url) else { return }
        (window?.rootViewController as? WebViewController)?.openInvitation(page)
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        Reminders.shared.clearDelivered()
        (window?.rootViewController as? WebViewController)?.appBecameActive()
    }
}
