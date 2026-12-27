import UIKit

/// How the app came up: did the person close its window since the last time, or did the phone close the app by itself to
/// free memory while the person was elsewhere? In the second case the page goes back to the screen that was left (the page
/// keeps which one it was); in the first it starts on home.
/// iOS throws away the window's session, and what was saved for it, when the person closes the window in the app switcher.
/// It keeps both when it is the one closing the app. So the same session, or its saved activity, means "never closed".
enum Opening {
    private static let key = "dribit.window"
    /// For the tests that drive the simulator: what each of the signs said on this opening.
    private(set) static var signs = ""

    static func look(at session: UISceneSession) -> Bool {
        let saved = session.stateRestorationActivity != nil
        let last = UserDefaults.standard.string(forKey: key)
        let same = last == session.persistentIdentifier
        UserDefaults.standard.set(session.persistentIdentifier, forKey: key)
        signs = "saved \(saved), same window \(same), first \(last == nil)"
        return saved || same
    }

    static func discarded(_ count: Int) { signs += ", discarded \(count)" }
}
