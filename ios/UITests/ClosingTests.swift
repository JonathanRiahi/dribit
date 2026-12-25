import Darwin
import XCTest

/// Run by the build workflow after PlacesTests, on the same made-up streak. Leaving the app and closing it are not the same:
/// a person who left finds the screen they left, also when the phone closed the app meanwhile to free memory, and a person
/// who closed the app's window starts again on home. The profile stands for "some screen that is not home".
final class ClosingTests: XCTestCase {
    private let board = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    private let out = ProcessInfo.processInfo.environment["PLACES_OUT"] ?? "/tmp/places"
    private let app = XCUIApplication()

    override func setUp() {
        continueAfterFailure = false
        try? FileManager.default.createDirectory(atPath: out, withIntermediateDirectories: true)
    }

    private func shoot(_ file: String) {
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(out)/\(file).png"))
        try? app.debugDescription.write(toFile: "\(out)/\(file).txt", atomically: true, encoding: .utf8)
    }

    /// Only the profile has this line, and only home has the streak banner of the made-up progress.
    private func onProfile(_ seconds: TimeInterval) -> Bool {
        app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "ההתקדמות נשמרת רק במכשיר הזה")).firstMatch.waitForExistence(timeout: seconds)
    }

    private func openProfile(_ file: String) {
        app.activate()
        let tab = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@ AND elementType IN %@", "פרופיל",
            [XCUIElement.ElementType.button.rawValue, XCUIElement.ElementType.link.rawValue, XCUIElement.ElementType.tab.rawValue])).firstMatch
        XCTAssertTrue(tab.waitForExistence(timeout: 90), "no profile tab")
        sleep(3)
        tab.tap()
        XCTAssertTrue(onProfile(15), "the profile did not open")
        shoot(file)
    }

    private func leave() {
        XCUIDevice.shared.press(.home)
        sleep(6) // long enough for the phone to put the app to sleep
    }

    func test1LeftAndBack() throws {
        openProfile("q1-profile")
        leave()
        app.activate()
        XCTAssertTrue(onProfile(20), "coming back did not show the screen that was left")
        shoot("q2-back-after-leaving")
    }

    func test2PhoneClosedIt() throws {
        openProfile("q3-profile")
        leave()
        // what the phone does when it needs memory: the app is stopped with no warning, and its window stays in the switcher
        let words = app.debugDescription
        let found = words.range(of: "pid: [0-9]+", options: .regularExpression).map { String(words[$0].dropFirst(5)) }
        let pid = try XCTUnwrap(found.flatMap { Int32($0) }, "no process number")
        XCTAssertEqual(kill(pid, SIGKILL), 0, "the app could not be stopped")
        XCTAssertTrue(app.wait(for: .notRunning, timeout: 15))
        sleep(2)
        app.activate()
        XCTAssertTrue(onProfile(60), "after the phone closed the app, it did not open on the screen that was left")
        shoot("q4-back-after-the-phone-closed-it")
    }

    func test3PersonClosedIt() throws {
        openProfile("q5-profile")
        leave()
        // the app switcher: a slow pull from the bottom edge, then the window is thrown up and away
        let bottom = board.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.999))
        bottom.press(forDuration: 0.1, thenDragTo: board.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.55)),
                     withVelocity: .slow, thenHoldForDuration: 1.5)
        sleep(2)
        shoot("q6-switcher")
        board.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
            .press(forDuration: 0.05, thenDragTo: board.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.02)),
                   withVelocity: .fast, thenHoldForDuration: 0)
        XCTAssertTrue(app.wait(for: .notRunning, timeout: 15), "the window was not closed")
        shoot("q7-closed")
        XCUIDevice.shared.press(.home)
        sleep(2)
        app.activate()
        let home = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "הרצף של 4 ימים")).firstMatch
        XCTAssertTrue(home.waitForExistence(timeout: 60), "home did not open")
        XCTAssertFalse(onProfile(3), "a closed app opened on the profile")
        shoot("q8-home-after-closing")
    }
}
