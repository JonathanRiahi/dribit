#if DEBUG
import SwiftUI

/// Test builds only: `-dribitWidgets light|dark` shows the widget's sizes side by side, for the build workflow's
/// pictures. The first wide one and the small one near the end are what the app really kept for the widget; the rest are examples.
struct WidgetPreview: View {
    let dark: Bool

    private var kept: StreakMoment { StreakStore.read()?.moments(from: Date()).first ?? .unknown(Date()) }
    private func sample(_ streak: Int, done: Bool = false, hot: Bool = false, label: String = "ימים ברצף", line: String, week: String = "111----") -> StreakMoment {
        StreakMoment(date: Date(), streak: streak, done: done, hot: hot, label: label, line: line, short: done ? "היום נעשה" : "חסר שיעור",
                     week: Array(week), weekday: 3, nextLabel: "השיעור הבא", next: "כמה עולה להיות במינוס?", start: "מתחילים רצף היום")
    }

    var body: some View {
        let done = sample(12, done: true, line: "השיעור של היום נעשה", week: "11o1---")
        let waits = sample(12, line: "שיעור אחד, והרצף ממשיך", week: "11o----")
        let hot = sample(12, hot: true, line: "הרצף נגמר בחצות", week: "11o----")
        let none = sample(0, line: "שיעור אחד, ומתחיל רצף", week: "-------")
        ScrollView {
            VStack(spacing: 18) {
                HStack(spacing: 18) { small(done); small(waits) }
                HStack(spacing: 18) { small(hot); small(none) }
                medium(kept)
                medium(hot)
                HStack(spacing: 24) {
                    circle(done); circle(waits)
                    StreakBar(moment: waits).frame(width: 170, height: 72)
                }
                .foregroundColor(.white)
                HStack(spacing: 18) { small(kept); small(.unknown(Date())) }
                medium(done)
            }
            .padding(.vertical, 40)
            .frame(maxWidth: .infinity)
        }
        .background(LinearGradient(colors: [Color(red: 0.24, green: 0.42, blue: 0.55), Color(red: 0.10, green: 0.20, blue: 0.30)], startPoint: .top, endPoint: .bottom).ignoresSafeArea())
        .preferredColorScheme(dark ? .dark : .light)
    }

    private func small(_ moment: StreakMoment) -> some View {
        StreakSmall(moment: moment).padding(16).frame(width: 170, height: 170)
            .background(StreakBackground(moment: moment)).clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
    }
    private func medium(_ moment: StreakMoment) -> some View {
        StreakMedium(moment: moment).padding(16).frame(width: 364, height: 170)
            .background(StreakBackground(moment: moment)).clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
    }
    private func circle(_ moment: StreakMoment) -> some View {
        StreakCircle(moment: moment).frame(width: 76, height: 76).background(Circle().fill(.white.opacity(0.18)))
    }
}
#endif
