import SwiftUI
import WidgetKit

/// The streak on the home screen and on the lock screen. It only shows what the app left for it (StreakStore): no
/// network, and nothing to set up. A tap opens the next lesson.
@main
struct DribitWidgets: WidgetBundle {
    var body: some Widget { StreakWidget() }
}

struct StreakEntry: TimelineEntry {
    let moment: StreakMoment
    var date: Date { moment.date }
}

struct StreakProvider: TimelineProvider {
    func placeholder(in context: Context) -> StreakEntry { StreakEntry(moment: .example(Date())) }

    func getSnapshot(in context: Context, completion: @escaping (StreakEntry) -> Void) {
        completion(context.isPreview ? StreakEntry(moment: .example(Date())) : entries()[0])
    }

    /// The whole plan at once. The app asks for a new one whenever something changes, so the phone never has to wake us.
    func getTimeline(in context: Context, completion: @escaping (Timeline<StreakEntry>) -> Void) {
        let all = entries()
        completion(Timeline(entries: all, policy: all.count > 1 ? .atEnd : .after(Date().addingTimeInterval(6 * 3600))))
    }

    private func entries() -> [StreakEntry] {
        let now = Date()
        let moments = StreakStore.read()?.moments(from: now) ?? []
        return (moments.isEmpty ? [.unknown(now)] : moments).map { StreakEntry(moment: $0) }
    }
}

struct StreakWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "streak", provider: StreakProvider()) { entry in
            StreakWidgetView(moment: entry.moment).widgetURL(URL(string: "dribit-widget://next"))
        }
        .configurationDisplayName("הרצף שלך")
        .description("כמה ימים ברצף, ואם השיעור של היום כבר נעשה.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}

struct StreakWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let moment: StreakMoment

    var body: some View {
        switch family {
        case .accessoryCircular:
            ZStack {
                AccessoryWidgetBackground()
                StreakCircle(moment: moment)
            }
            .backgroundOfWidget { Color.clear }
        case .accessoryRectangular:
            StreakBar(moment: moment).backgroundOfWidget { Color.clear }
        case .accessoryInline:
            Label(moment.streak > 0 ? "\(moment.streak) \(moment.label), \(moment.short)" : moment.short, systemImage: moment.done ? "flame.fill" : "flame")
        case .systemMedium:
            StreakMedium(moment: moment).paddedBeforeIOS17().backgroundOfWidget { StreakBackground(moment: moment) }
        default:
            StreakSmall(moment: moment).paddedBeforeIOS17().backgroundOfWidget { StreakBackground(moment: moment) }
        }
    }
}

private extension View {
    /// From iOS 17 the phone itself keeps a margin around a widget and draws its background.
    @ViewBuilder func paddedBeforeIOS17() -> some View {
        if #available(iOS 17.0, *) { self } else { padding(16) }
    }

    @ViewBuilder func backgroundOfWidget<Back: View>(@ViewBuilder _ back: () -> Back) -> some View {
        if #available(iOS 17.0, *) {
            containerBackground(for: .widget, content: back)
        } else {
            background(back())
        }
    }
}
