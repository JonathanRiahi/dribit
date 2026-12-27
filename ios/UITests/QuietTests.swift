import XCTest

/// Run by the build workflow on a simulator the app was just removed from, so the phone was never asked anything.
/// The quiet permission (1.0.2, Reminders.quiet) is taken with no question on screen, so that one message can wait in
/// the notification list for someone who left the first lesson in the middle. Two things about it can only be seen on
/// a phone:
///  1. the message is planned without any question, and is left in the list with no banner (pictures r1 to r3);
///  2. the phone's real question still comes afterwards, when the person picks an hour for the daily reminder, and
///     "Allow" there gives the full permission. If it did not, the quiet permission would cost the real reminders,
///     so nothing is uploaded to Apple after a miss here.
/// The page's own code is not part of this: a script handed to the app at launch talks to the phone side directly and
/// writes what it heard on the screen sign (ScreenSign; `debug.sign` keeps it in the app, so a reload cannot wipe it).
final class QuietTests: XCTestCase {
    private let board = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    private let out = ProcessInfo.processInfo.environment["PLACES_OUT"] ?? "/tmp/places"
    private let app = XCUIApplication()

    private static let say = """
    var N = window.DribitNative, said = [];
    function say(s) {
      said.push(s); window.__testSign = 'quiet ' + said.join(' | ');
      try { N.call('debug.sign', { text: window.__testSign }); } catch (e) { /* the page's own sign is left */ }
    }
    """

    /// Takes the quiet permission and plans one quiet message 20 seconds ahead, in the words the page sends
    /// (config.js, tomorrow.quiet), so that picture r3 shows the message as a person gets it.
    private static let planScript = """
    (async function () {
      \(say)
      try {
        var a = await N.call('notifications.status'); say('start=' + a.permission);
        var q = await N.call('notifications.quiet'); say('quiet=' + q.permission + ' show=' + q.show);
        var s = await N.call('notifications.schedule', { items: [{ id: 'quiet-test', kind: 'quiet', at: Date.now() + 20000,
          title: '📍 עוד 2 דקות וסיימת', body: 'השיעור שמור בדיוק איפה שעצרת. בסוף מגלים כמה הולך לך בשנה על שק"ם וקפה.' }] });
        var p = await N.call('notifications.pending'), it = (p.items || [])[0] || {};
        say('planned=' + s.scheduled + ':' + (it.quiet ? 'quiet' : 'loud') + ':' + it.kind);
      } catch (e) { say('ERROR ' + (e && e.message || e)); }
    })();
    """

    /// Asks the phone's real question, the way the hour pick at the end of the first lesson does.
    private static let askScript = """
    (async function () {
      \(say)
      try {
        var a = await N.call('notifications.status'); say('start=' + a.permission + ' show=' + a.show);
        say('asking');
        var r = await N.call('notifications.request'); say('asked=' + r.permission + ' show=' + r.show);
      } catch (e) { say('ERROR ' + (e && e.message || e)); }
    })();
    """

    override func setUp() {
        continueAfterFailure = false
        try? FileManager.default.createDirectory(atPath: out, withIntermediateDirectories: true)
    }

    /// Opens the app with a script for its page. The script goes packed in base64, on the launch line and in the
    /// environment (AppConfig.debugScript): handed over as it is, it never reached the page from here.
    private func start(_ script: String) {
        let packed = Data(script.utf8).base64EncodedString()
        app.launchArguments = ["-dribitJS64", packed]
        app.launchEnvironment["DRIBIT_JS64"] = packed
        app.launch()
    }

    private func shoot(_ file: String) {
        try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "\(out)/\(file).png"))
        try? board.debugDescription.write(toFile: "\(out)/\(file).txt", atomically: true, encoding: .utf8)
    }

    /// Waits until the script's sign holds one of the words (or says ERROR), and hands back what it says.
    private func heard(_ words: [String], _ seconds: TimeInterval) -> String {
        let end = Date().addingTimeInterval(seconds)
        var sign = ""
        repeat {
            sign = ScreenSign.read(app)
            if sign.hasPrefix("quiet "), (words + ["ERROR"]).contains(where: { sign.contains($0) }) { return sign }
            sleep(1)
        } while Date() < end
        return sign
    }

    func test1QuietMessageWithNoQuestion() throws {
        start(Self.planScript)
        let got = heard(["planned="], 90)
        print("QUIET plan: \(got)")
        print("QUIET app at the plan: \(ScreenSign.note(app))")
        if !got.contains("planned=") { shoot("r0-plan-not-heard") }
        XCTAssertTrue(got.contains("start=default"), "the phone had already been asked before this test: \(got)")
        XCTAssertTrue(got.contains("quiet=provisional"), "the quiet permission was not given: \(got)")
        XCTAssertTrue(got.contains("planned=1:quiet:quiet"), "the quiet message was not planned as a quiet one: \(got)")
        XCTAssertFalse(board.alerts.firstMatch.exists, "the quiet permission put a question on screen")
        shoot("r1-no-question")
        // the message is due 20 seconds after it was planned; the app goes to the back, so the phone shows it its own way
        XCUIDevice.shared.press(.home)
        sleep(30)
        shoot("r2-home-screen-no-banner")
        // the notification list: a pull down from the top edge, left of the middle (the right corner is the control centre)
        board.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.0))
            .press(forDuration: 0.1, thenDragTo: board.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.8)),
                   withVelocity: .default, thenHoldForDuration: 0.3)
        sleep(3)
        shoot("r3-quiet-message-in-the-list")
        var list = board.debugDescription
        print("QUIET list: message \(list.contains("עוד 2 דקות וסיימת") ? "is in the list" : "not found in the list"), keep button \(list.contains("Keep") ? "shown" : "not shown")")
        // older messages sit one pull further up, under "Notification Center": a quiet one may be only there
        board.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.7))
            .press(forDuration: 0.1, thenDragTo: board.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3)),
                   withVelocity: .default, thenHoldForDuration: 0.3)
        sleep(2)
        shoot("r3b-one-pull-further-up")
        list = board.debugDescription
        print("QUIET list, one pull further up: message \(list.contains("עוד 2 דקות וסיימת") ? "is in the list" : "not found in the list"), keep button \(list.contains("Keep") ? "shown" : "not shown")")
        XCUIDevice.shared.press(.home)
        sleep(1)
    }

    func test2RealQuestionStillComes() throws {
        start(Self.askScript)
        let before = heard(["asking"], 90)
        print("QUIET before the question: \(before)")
        print("QUIET app at the question: \(ScreenSign.note(app))")
        if !before.contains("asking") { shoot("r0-question-not-asked") }
        XCTAssertTrue(before.contains("start=provisional"), "the quiet permission was not in place before the question: \(before)")
        let alert = board.alerts.firstMatch
        XCTAssertTrue(alert.waitForExistence(timeout: 30), "with the quiet permission in place the phone did not ask its own question")
        shoot("r4-real-question-after-quiet")
        print("QUIET question buttons: \(alert.buttons.allElementsBoundByIndex.map { $0.label }.joined(separator: " | "))")
        let allow = alert.buttons["Allow"]
        if allow.exists { allow.tap() } else { alert.buttons.element(boundBy: alert.buttons.count - 1).tap() }
        let after = heard(["asked="], 30)
        print("QUIET after Allow: \(after)")
        XCTAssertTrue(after.contains("asked=granted"), "Allow did not give the full permission: \(after)")
        let shows = after.components(separatedBy: "asked=").last ?? ""
        print("QUIET after Allow a reminder shows \(shows.contains("lock") || shows.contains("banner") ? "on the screen" : "ONLY IN THE LIST")")
        sleep(1)
        shoot("r5-after-allow")
    }
}
