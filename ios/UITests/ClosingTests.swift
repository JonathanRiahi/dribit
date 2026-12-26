import Darwin
import XCTest

/// Run by the build workflow on the same made-up streak as PlacesTests. Leaving the app and closing it are not the same:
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

    /// From the home screen of the phone, with a tap on the icon, as a person does.
    private func openFromIcon() {
        XCUIDevice.shared.press(.home)
        sleep(2)
        let icon = board.icons["דריבית"].firstMatch
        for _ in 0..<3 where !(icon.exists && icon.isHittable) {
            board.swipeLeft()
            sleep(1)
        }
        XCTAssertTrue(icon.waitForExistence(timeout: 10), "the app's icon is not on the home screen")
        icon.tap()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 30), "the app did not open")
    }

    private func openProfile(_ file: String) {
        app.activate()
        // a question of the phone may still be on screen from the step before (the reminder)
        let question = board.alerts.buttons.firstMatch
        if question.waitForExistence(timeout: 3) { question.tap() }
        let end = Date().addingTimeInterval(120)
        while Date() < end {
            let screen = ScreenSign.read(app)
            if screen == "profile" { break }
            if screen.hasSuffix("sheet") {
                // the grey above a sheet closes it
                app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.1)).tap()
            } else if screen != "loading" && screen != "no sign" {
                // the profile is the last tab, at the bottom left
                app.coordinate(withNormalizedOffset: CGVector(dx: 0.1, dy: 1)).withOffset(CGVector(dx: 0, dy: -70)).tap()
            }
            sleep(2)
        }
        shoot(file)
        XCTAssertEqual(ScreenSign.read(app), "profile", "the profile did not open")
    }

    private func leave() {
        XCUIDevice.shared.press(.home)
        sleep(6) // long enough for the phone to put the app to sleep
    }

    /// The screen the app came up on, once the page is there and had time to settle.
    private func screenNow(_ file: String) -> String {
        let end = Date().addingTimeInterval(90)
        while Date() < end, ["loading", "no sign"].contains(ScreenSign.read(app)) { sleep(1) }
        sleep(4)
        shoot(file)
        let screen = ScreenSign.read(app)
        print("OPENED \(file): \(screen), \(app.descendants(matching: .any)["screen-sign"].firstMatch.value ?? "nothing")")
        return screen
    }

    func test1LeftAndBack() throws {
        openProfile("q1-profile")
        leave()
        openFromIcon()
        XCTAssertEqual(screenNow("q2-back-after-leaving"), "profile")
    }

    func test2PhoneClosedIt() throws {
        openProfile("q3-profile")
        // what the phone does when it needs memory: the app is stopped with no warning, and its window stays in the switcher
        let words = app.debugDescription
        let found = words.range(of: "pid: [0-9]+", options: .regularExpression).map { String(words[$0].dropFirst(5)) }
        let pid = try XCTUnwrap(found.flatMap { Int32($0) }, "no process number")
        leave()
        XCTAssertEqual(kill(pid, SIGKILL), 0, "the app could not be stopped")
        XCTAssertTrue(app.wait(for: .notRunning, timeout: 15), "the app is still running")
        sleep(2)
        openFromIcon()
        XCTAssertEqual(screenNow("q4-back-after-the-phone-closed-it"), "profile")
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
        let closed = app.wait(for: .notRunning, timeout: 15)
        shoot("q7-closed")
        XCTAssertTrue(closed, "the window was not closed")
        openFromIcon()
        XCTAssertTrue(screenNow("q8-home-after-closing").hasPrefix("home"), "a closed app did not open on home")
    }
}
