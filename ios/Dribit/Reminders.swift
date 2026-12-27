import Foundation
import UserNotifications

/// The daily reminder. The phone itself shows it at the hour the page asked for, so no server is involved:
/// the page hands over the next days' reminders each time it opens or a lesson ends, and the app plans them.
final class Reminders: NSObject, UNUserNotificationCenterDelegate {
    static let shared = Reminders()

    private let center = UNUserNotificationCenter.current()
    /// The reminder that was tapped to open the app, kept until the page asks for it.
    private var opened: [String: Any]?
    /// Called on the main queue when a reminder is tapped.
    var onOpen: (() -> Void)?

    /// The phone's answer: `permission` is "granted", "denied" or "default" (not asked yet), the same words the web uses,
    /// or "provisional" (1.0.2): the phone's quiet permission, which nobody is asked for. What arrives under it is only
    /// left in the notification list, with "Keep" and "Turn Off" under it. `show` lists where a message really shows
    /// ("lock,banner,list,sound"), because someone who taps "Keep" may choose to go on getting them quietly.
    func status(_ done: @escaping ([String: Any]) -> Void) {
        center.getNotificationSettings { settings in
            let places: [(String, Bool)] = [
                ("lock", settings.lockScreenSetting == .enabled),
                ("banner", settings.alertSetting == .enabled && settings.alertStyle != .none),
                ("list", settings.notificationCenterSetting == .enabled),
                ("sound", settings.soundSetting == .enabled)
            ]
            let reply: [String: Any] = [
                "permission": Reminders.word(settings.authorizationStatus),
                "show": places.filter { $0.1 }.map { $0.0 }.joined(separator: ",")
            ]
            DispatchQueue.main.async { done(reply) }
        }
    }

    private static func word(_ status: UNAuthorizationStatus) -> String {
        switch status {
        case .authorized, .ephemeral: return "granted"
        case .provisional: return "provisional"
        case .denied: return "denied"
        default: return "default"
        }
    }

    /// The phone's own question. Answered by the state after it, not by the question's yes or no: with the quiet
    /// permission in place "granted" must still mean that the person saw the question and allowed.
    func request(_ done: @escaping ([String: Any]) -> Void) {
        center.requestAuthorization(options: [.alert, .sound]) { _, _ in self.status(done) }
    }

    /// 1.0.2: the quiet permission, taken with no question on screen. Only while the person was never asked anything, so
    /// it never stands in for the real question and never touches a "no". The page asks for it when someone starts the
    /// first lesson, so that one message can wait in the list the next day for whoever left in the middle.
    func quiet(_ done: @escaping ([String: Any]) -> Void) {
        center.getNotificationSettings { settings in
            guard settings.authorizationStatus == .notDetermined else { self.status(done); return }
            self.center.requestAuthorization(options: [.alert, .sound, .provisional]) { _, _ in self.status(done) }
        }
    }

    /// Replaces every planned reminder with `items`: `at` (milliseconds since 1970), `title`, `body`, `id`, `kind`.
    /// An item of kind "quiet" is left in the list without a sound and without lighting the screen, whatever the permission.
    func schedule(_ items: [[String: Any]], done: @escaping (Int) -> Void) {
        center.removeAllPendingNotificationRequests()
        let now = Date()
        let lock = NSLock()
        var planned = 0
        let group = DispatchGroup()
        for item in items.prefix(60) { // iOS keeps at most 64 planned notifications per app
            guard let at = (item["at"] as? NSNumber)?.doubleValue,
                  let body = item["body"] as? String, !body.isEmpty else { continue }
            let date = Date(timeIntervalSince1970: at / 1000)
            guard date.timeIntervalSince(now) > 5 else { continue }
            let id = (item["id"] as? String) ?? "reminder-\(Int(at / 1000))"
            let content = UNMutableNotificationContent()
            content.title = (item["title"] as? String) ?? ""
            content.body = body
            let kind = (item["kind"] as? String) ?? "daily"
            if kind == "quiet" { content.interruptionLevel = .passive } else { content.sound = .default }
            content.userInfo = ["id": id, "kind": kind]
            let parts = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute, .second], from: date)
            let trigger = UNCalendarNotificationTrigger(dateMatching: parts, repeats: false)
            group.enter()
            center.add(UNNotificationRequest(identifier: id, content: content, trigger: trigger)) { error in
                if error == nil { lock.lock(); planned += 1; lock.unlock() }
                group.leave()
            }
        }
        group.notify(queue: .main) { done(planned) }
    }

    func cancelAll() {
        center.removeAllPendingNotificationRequests()
        center.removeAllDeliveredNotifications()
    }

    /// Opening the app clears old reminders from the notification list.
    func clearDelivered() {
        center.removeAllDeliveredNotifications()
    }

    func pending(_ done: @escaping ([[String: Any]]) -> Void) {
        center.getPendingNotificationRequests { requests in
            let list: [[String: Any]] = requests.map { request in
                var row: [String: Any] = [
                    "id": request.identifier, "body": request.content.body, "title": request.content.title,
                    "kind": (request.content.userInfo["kind"] as? String) ?? "daily",
                    "quiet": request.content.interruptionLevel == .passive
                ]
                if let next = (request.trigger as? UNCalendarNotificationTrigger)?.nextTriggerDate() {
                    row["at"] = next.timeIntervalSince1970 * 1000
                }
                return row
            }
            DispatchQueue.main.async { done(list) }
        }
    }

    /// Hands over the tapped reminder once.
    func takeOpened() -> [String: Any]? {
        let value = opened
        opened = nil
        return value
    }

    // MARK: UNUserNotificationCenterDelegate

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([]) // the app is already open: no banner over the lesson
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                withCompletionHandler completionHandler: @escaping () -> Void) {
        let info = response.notification.request.content.userInfo
        let data: [String: Any] = [
            "id": (info["id"] as? String) ?? response.notification.request.identifier,
            "kind": (info["kind"] as? String) ?? "daily"
        ]
        DispatchQueue.main.async {
            self.opened = data
            self.onOpen?()
            completionHandler()
        }
    }
}
