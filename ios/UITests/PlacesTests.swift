import XCTest

/// Run by the build workflow in the simulator: what a person sees outside the app. The long press on the icon, a tap on
/// its line, and the widget put on the home screen (so the real widget reads what the real app left for it).
/// Pictures and the words on screen go to the folder in the PLACES_OUT variable on the build machine.
final class PlacesTests: XCTestCase {
    private let board = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    private let out = ProcessInfo.processInfo.environment["PLACES_OUT"] ?? "/tmp/places"
    private let appName = "דריבית"

    override func setUp() {
        continueAfterFailure = false
        try? FileManager.default.createDirectory(atPath: out, withIntermediateDirectories: true)
    }

    private func shoot(_ file: String) {
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(out)/\(file).png"))
        try? board.debugDescription.write(toFile: "\(out)/\(file).txt", atomically: true, encoding: .utf8)
    }

    private func seededApp() throws -> XCUIApplication {
        let seed = try String(contentsOfFile: ProcessInfo.processInfo.environment["PLACES_SEED"] ?? "", encoding: .utf8)
        let app = XCUIApplication()
        app.launchArguments = ["-dribitJS", "window.__seed='widget'; if (!localStorage.getItem('seeded')) { localStorage.setItem('seeded', '1'); \(seed) }"]
        app.launch()
        // a question of the phone may still be on screen from the step before (the reminder); it also holds back the home button
        let question = board.alerts.buttons.firstMatch
        if question.waitForExistence(timeout: 5) { question.tap() }
        // the first load, the made-up progress, and the load after it: the build machine can take a minute for these
        let streak = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "הרצף של 4 ימים")).firstMatch
        if !streak.waitForExistence(timeout: 90) { shoot("p0-no-streak") }
        sleep(3)
        return app
    }

    private func icon() -> XCUIElement {
        XCUIDevice.shared.press(.home)
        sleep(2)
        let icon = board.icons[appName].firstMatch
        for _ in 0..<3 where !(icon.exists && icon.isHittable) {
            board.swipeLeft()
            sleep(1)
        }
        return icon
    }

    func test1IconMenu() throws {
        let app = try seededApp()
        shoot("p1-app")
        let icon = icon()
        XCTAssertTrue(icon.waitForExistence(timeout: 10), "the app's icon is not on the home screen")
        icon.press(forDuration: 1.5)
        sleep(2)
        shoot("p2-icon-menu")
        let line = board.buttons.matching(NSPredicate(format: "label CONTAINS %@", "כמה יישאר לי בשחרור")).firstMatch
        XCTAssertTrue(line.waitForExistence(timeout: 5), "the icon's menu has no calculator line")
        XCTAssertTrue(board.buttons.matching(NSPredicate(format: "label CONTAINS %@", "השיעור הבא")).firstMatch.exists, "the icon's menu has no lesson line")
        line.tap()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 15))
        sleep(5)
        shoot("p3-calculator")
    }

    func test2Widget() throws {
        let icon = icon()
        icon.press(forDuration: 1.5)
        sleep(2)
        let edit = board.buttons.matching(NSPredicate(format: "label CONTAINS 'Edit Home Screen'")).firstMatch
        XCTAssertTrue(edit.waitForExistence(timeout: 5))
        edit.tap()
        sleep(2)
        shoot("p4-editing")
        board.buttons["Edit"].firstMatch.tap()
        sleep(1)
        board.buttons["Add Widget"].firstMatch.tap()
        sleep(4)
        shoot("p5-widget-list")
        let search = board.searchFields.firstMatch
        XCTAssertTrue(search.waitForExistence(timeout: 5))
        search.tap()
        search.typeText(appName)
        sleep(3)
        shoot("p6-search")
        let found = board.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@ AND elementType IN %@", appName,
            [XCUIElement.ElementType.cell.rawValue, XCUIElement.ElementType.button.rawValue])).firstMatch
        XCTAssertTrue(found.waitForExistence(timeout: 5))
        found.tap()
        sleep(3)
        shoot("p7-gallery")
        board.buttons.matching(NSPredicate(format: "label CONTAINS 'Add Widget'")).firstMatch.tap()
        sleep(3)
        XCUIDevice.shared.press(.home)
        sleep(4)
        shoot("p8-widget")
        // a tap on it opens the next lesson
        let widget = board.icons.matching(NSPredicate(format: "label CONTAINS %@", appName)).firstMatch
        if widget.exists { widget.tap(); sleep(6); shoot("p9-from-widget") }
    }
}
