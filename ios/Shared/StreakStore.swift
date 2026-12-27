import Foundation
import Security

/// What the streak widget shows, day by day. The web app writes it (widgetData in app.js) and hands it to the phone, so
/// every word here comes from the page and can change without an app update.
struct StreakPlan: Codable {
    struct Day: Codable {
        let d: String       // 2026-12-25
        let n: Int          // the streak on that day, if no lesson is done before it
        let done: Bool      // today's lesson is done
        let week: String    // Sunday to Saturday: 1 = a lesson, o = a day off kept the streak, - = nothing
        let label: String
        let line: String
        let eve: String     // the line of the evening, or empty
        let hot: Bool       // the streak ends at midnight: the evening turns orange
        let short: String   // two words, for the lock screen
    }
    let v: Int
    let eveHour: Int
    let start: String       // the title when there is no streak
    let nextLabel: String
    let next: String        // the next lesson's name, or empty
    let days: [Day]
}

/// One look of the widget, and when it starts.
struct StreakMoment {
    var date: Date
    var known = true
    var streak = 0
    var done = false
    var hot = false
    var label = ""
    var line = ""
    var short = ""
    var week: [Character] = []
    var weekday = 0         // 0 = Sunday
    var nextLabel = ""
    var next = ""
    var start = ""

    /// Before the app was opened once with this version, nothing is known, so nothing is claimed about the streak.
    static func unknown(_ date: Date) -> StreakMoment {
        StreakMoment(date: date, known: false, label: "הרצף שלך", line: "פותחים את דריבית, והרצף מופיע כאן", short: "הרצף שלך")
    }

    /// The example in the phone's list of widgets.
    static func example(_ date: Date) -> StreakMoment {
        StreakMoment(date: date, streak: 7, done: true, label: "ימים ברצף", line: "השיעור של היום נעשה", short: "היום נעשה",
                     week: Array("1111---"), weekday: 3, nextLabel: "השיעור הבא", next: "מה זה ריבית?", start: "מתחילים רצף היום")
    }
}

extension StreakPlan {
    /// The phone's own calendar may be the Hebrew one; the page always counts in the ordinary one.
    static var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .current
        return calendar
    }

    static func key(_ date: Date) -> String {
        let part = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", part.year ?? 0, part.month ?? 0, part.day ?? 0)
    }

    /// Everything the widget will show from now on: a change at midnight, and one in the evening of a day with no lesson.
    func moments(from now: Date) -> [StreakMoment] {
        let calendar = Self.calendar
        let today = calendar.startOfDay(for: now)
        var out: [StreakMoment] = []
        for ahead in 0..<days.count {
            guard let midnight = calendar.date(byAdding: .day, value: ahead, to: today),
                  let day = days.first(where: { $0.d == Self.key(midnight) }) else { continue }
            var look = StreakMoment(date: max(midnight, now), streak: day.n, done: day.done, label: day.label, line: day.line,
                                    short: day.short, week: Array(day.week), weekday: calendar.component(.weekday, from: midnight) - 1,
                                    nextLabel: nextLabel, next: next, start: start)
            var evening = look
            evening.line = day.eve
            evening.hot = day.hot
            let at = calendar.date(bySettingHour: eveHour, minute: 0, second: 0, of: midnight) ?? midnight
            if day.eve.isEmpty { out.append(look); continue }
            if now >= at { evening.date = look.date; out.append(evening); continue }
            evening.date = at
            look.hot = false
            out.append(look)
            out.append(evening)
        }
        // the app was not opened for longer than the plan: no streak is left, and the words of a day without one fit
        if out.isEmpty, let last = days.last {
            out.append(StreakMoment(date: now, label: last.label, line: last.n == 0 ? last.line : "", short: start,
                                    week: Array("-------"), weekday: calendar.component(.weekday, from: now) - 1,
                                    nextLabel: nextLabel, next: next, start: start))
        }
        return out
    }
}

/// Where the app leaves the plan for the widget: a keychain item both may read. (The widget is a separate program and
/// cannot see the web app's own storage.) Nothing personal is in it: the streak, and the next lesson's name.
enum StreakStore {
    private static var query: [String: Any] {
        var query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "com.dribit.app.streak",
            kSecAttrAccount as String: "plan"
        ]
        if let group = Bundle.main.object(forInfoDictionaryKey: "DribitKeychainGroup") as? String, !group.isEmpty {
            query[kSecAttrAccessGroup as String] = group
        }
        return query
    }

    /// nil when it was kept; otherwise the phone's reason.
    static func write(_ json: String) -> OSStatus? {
        guard let data = json.data(using: .utf8), (try? JSONDecoder().decode(StreakPlan.self, from: data)) != nil else { return errSecParam }
        let update = SecItemUpdate(query as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if update == errSecSuccess { return nil }
        guard update == errSecItemNotFound else { return update }
        var item = query
        item[kSecValueData as String] = data
        // the lock screen shows the widget while the phone is locked
        item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let add = SecItemAdd(item as CFDictionary, nil)
        return add == errSecSuccess ? nil : add
    }

    static func read() -> StreakPlan? {
        var ask = query
        ask[kSecReturnData as String] = true
        ask[kSecMatchLimit as String] = kSecMatchLimitOne
        var found: CFTypeRef?
        guard SecItemCopyMatching(ask as CFDictionary, &found) == errSecSuccess, let data = found as? Data else { return nil }
        return try? JSONDecoder().decode(StreakPlan.self, from: data)
    }

    static func clear() {
        SecItemDelete(query as CFDictionary)
    }
}
