import XCTest

/// Which screen of the web page is on: the app's test build writes it on an invisible sign (WebViewController), because
/// the words of the page itself do not reach these tests.
enum ScreenSign {
    static func read(_ app: XCUIApplication) -> String {
        let sign = app.descendants(matching: .any)["screen-sign"].firstMatch
        return sign.exists ? sign.label : "no sign"
    }

    /// What the app's test build noted beside the sign: how it was opened, and what became of a test's script.
    static func note(_ app: XCUIApplication) -> String {
        let sign = app.descendants(matching: .any)["screen-sign"].firstMatch
        return sign.exists ? ((sign.value as? String) ?? "nothing") : "no sign"
    }

    /// True as soon as the page is on that screen, with or without a sheet over it.
    static func wait(_ app: XCUIApplication, _ screen: String, _ seconds: TimeInterval) -> Bool {
        let end = Date().addingTimeInterval(seconds)
        repeat {
            if read(app).hasPrefix(screen) { return true }
            sleep(1)
        } while Date() < end
        return false
    }
}
