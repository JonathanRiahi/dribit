import CoreText
import SwiftUI

// The look of the streak widget: the flame, the big number and the week of the app's own streak screen.
// Shared by the widget itself and by the test builds' picture screen (WidgetPreview.swift).

enum StreakLook {
    static func color(_ light: UInt32, _ dark: UInt32) -> Color {
        Color(UIColor { traits in
            let hex = traits.userInterfaceStyle == .dark ? dark : light
            return UIColor(red: CGFloat(hex >> 16 & 255) / 255, green: CGFloat(hex >> 8 & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: 1)
        })
    }
    // the same values as in styles.css
    static let paper = color(0xFFFFFF, 0x14231F)
    static let ink = color(0x12302A, 0xE7F1EC)
    static let ink2 = color(0x4E655E, 0xA9BDB5)
    static let ink3 = color(0x7A8E87, 0x7F948C)
    static let line = color(0xD3DFD4, 0x2C403A)
    static let dot = color(0xE6EEE5, 0x1D302B)
    static let flame = color(0xF27A1A, 0xFF9440)
    static let green = color(0x0E6E58, 0x4CC3A3)
    static let blue = color(0x2F6FD0, 0x7FB0F5)
    static let blueSoft = color(0xDCE7FA, 0x1B2F4D)
    static let hotTop = Color(red: 0.953, green: 0.518, blue: 0.133)
    static let hotBottom = Color(red: 0.851, green: 0.361, blue: 0.043)

    /// The app's fonts, registered once in whichever program runs this.
    private static let fonts: Void = {
        for name in ["Fredoka-Bold", "Fredoka-SemiBold", "Assistant-SemiBold"] {
            if let url = Bundle.main.url(forResource: name, withExtension: "ttf") { CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil) }
        }
    }()
    static func number(_ size: CGFloat) -> Font { _ = fonts; return .custom("Fredoka-Bold", fixedSize: size) }
    static func title(_ size: CGFloat) -> Font { _ = fonts; return .custom("Fredoka-SemiBold", fixedSize: size) }
    static func text(_ size: CGFloat) -> Font { _ = fonts; return .custom("Assistant-SemiBold", fixedSize: size) }
}

/// The two shapes of the app's flame (ICON.flame in app.js, a 24 by 24 drawing).
private struct FlameShape: Shape {
    let inner: Bool

    func path(in rect: CGRect) -> Path {
        let scale = min(rect.width, rect.height) / 24
        let left = rect.midX - 12 * scale, top = rect.midY - 12 * scale
        func at(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: left + x * scale, y: top + y * scale) }
        var path = Path()
        if inner {
            path.move(to: at(12, 2))
            path.addCurve(to: at(9.6, 8.7), control1: at(12.6, 5.2), control2: at(11, 7))
            path.addCurve(to: at(7, 14.4), control1: at(8.2, 10.4), control2: at(7, 12))
            path.addCurve(to: at(12, 20), control1: at(7, 17.5), control2: at(9.2, 20))
            path.addCurve(to: at(17, 14.6), control1: at(14.8, 20), control2: at(17, 17.6))
            path.addCurve(to: at(15.4, 10.3), control1: at(17, 12.8), control2: at(16.3, 11.4))
            path.addCurve(to: at(13.4, 12.9), control1: at(15.1, 11.6), control2: at(14.4, 12.5))
            path.addCurve(to: at(12, 2), control1: at(13.9, 9.4), control2: at(13, 5.6))
        } else {
            path.move(to: at(12, 22))
            path.addCurve(to: at(5, 14.7), control1: at(8, 22), control2: at(5, 18.9))
            path.addCurve(to: at(8.2, 7.5), control1: at(5, 11.4), control2: at(6.8, 9.2))
            path.addCurve(to: at(10.3, 2), control1: at(9.5, 5.9), control2: at(10.6, 4.6))
            path.addLine(to: at(10.2, 1.1))
            path.addLine(to: at(11.1, 1.4))
            path.addCurve(to: at(19, 14.7), control1: at(15.7, 3), control2: at(19, 7.7))
            path.addCurve(to: at(12, 22), control1: at(19, 18.9), control2: at(16, 22))
        }
        path.closeSubpath()
        return path
    }
}

struct Flame: View {
    let color: Color
    let size: CGFloat

    var body: some View {
        ZStack {
            FlameShape(inner: false).fill(color.opacity(0.35))
            FlameShape(inner: true).fill(color)
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

/// The background of the home screen sizes: white (dark at night), or orange in the evening when the streak is about to end.
struct StreakBackground: View {
    let moment: StreakMoment

    var body: some View {
        if moment.hot {
            LinearGradient(colors: [StreakLook.hotTop, StreakLook.hotBottom], startPoint: .top, endPoint: .bottom)
        } else {
            StreakLook.paper
        }
    }
}

private extension StreakMoment {
    /// Orange when today's lesson is done, grey-green while it waits, white on the orange evening.
    var flameColor: Color { hot ? .white : done ? StreakLook.flame : StreakLook.ink3 }
    var numberColor: Color { hot ? .white : done ? StreakLook.flame : StreakLook.ink }
    var labelColor: Color { hot ? .white : done ? StreakLook.flame : StreakLook.ink2 }
    var lineColor: Color { hot ? .white : done ? StreakLook.green : StreakLook.ink2 }
}

private struct StreakNumber: View {
    let moment: StreakMoment

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if moment.streak > 0 {
                HStack(spacing: 4) {
                    Flame(color: moment.flameColor, size: 54)
                    Text(String(moment.streak))
                        .font(StreakLook.number(moment.streak > 99 ? 42 : 54))
                        .foregroundColor(moment.numberColor)
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                }
                .padding(.leading, -8) // the drawing has air on its sides
                Text(moment.label).font(StreakLook.title(17)).foregroundColor(moment.labelColor)
            } else {
                Flame(color: StreakLook.ink3, size: 50).padding(.leading, -9)
                Text(moment.known ? moment.start : moment.label)
                    .font(StreakLook.title(18)).foregroundColor(StreakLook.ink)
                    .lineLimit(2).fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

/// The small square.
struct StreakSmall: View {
    let moment: StreakMoment

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            StreakNumber(moment: moment)
            Spacer(minLength: 4)
            Text(moment.line)
                .font(StreakLook.text(15)).foregroundColor(moment.lineColor)
                .lineLimit(2).minimumScaleFactor(0.85).fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .environment(\.layoutDirection, .rightToLeft)
        .accessibilityElement(children: .combine)
    }
}

/// The wide one: the streak, the week, and the next lesson.
struct StreakMedium: View {
    let moment: StreakMoment
    private static let letters = Array("אבגדהוש")

    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            StreakSmall(moment: moment).frame(width: 118)
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 0) {
                    ForEach(0..<7, id: \.self) { day in
                        dot(day)
                        if day < 6 { Spacer(minLength: 0) }
                    }
                }
                .accessibilityHidden(true)
                Spacer(minLength: 8)
                if !moment.next.isEmpty {
                    Text(moment.nextLabel).font(StreakLook.text(13)).foregroundColor(moment.hot ? .white.opacity(0.9) : StreakLook.ink3)
                    Text(moment.next)
                        .font(StreakLook.title(16)).foregroundColor(moment.hot ? .white : StreakLook.ink)
                        .lineLimit(2).minimumScaleFactor(0.85).fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
        .environment(\.layoutDirection, .rightToLeft)
    }

    private func dot(_ day: Int) -> some View {
        let mark: Character = day < moment.week.count ? moment.week[day] : "-"
        let today = day == moment.weekday && !moment.week.isEmpty
        let learned = mark == "1", off = mark == "o"
        let fill: Color = moment.hot ? .white.opacity(learned ? 1 : 0.22) : learned ? StreakLook.flame : off ? StreakLook.blueSoft : StreakLook.dot
        let ring: Color = moment.hot ? .white : off ? StreakLook.blue : StreakLook.flame
        return VStack(spacing: 4) {
            Text(String(Self.letters[day]))
                .font(StreakLook.text(12))
                .foregroundColor(moment.hot ? .white : today ? StreakLook.flame : StreakLook.ink3)
            ZStack {
                Circle().fill(fill)
                if today || off { Circle().strokeBorder(ring, lineWidth: 2) }
                if learned {
                    Image(systemName: "checkmark").font(.system(size: 10, weight: .heavy)).foregroundColor(moment.hot ? StreakLook.hotBottom : .white)
                } else if off {
                    Image(systemName: "umbrella.fill").font(.system(size: 9, weight: .bold)).foregroundColor(moment.hot ? .white : StreakLook.blue)
                }
            }
            .frame(width: 22, height: 22)
        }
    }
}

// MARK: - The lock screen (the phone colours these by itself)

struct StreakCircle: View {
    let moment: StreakMoment

    var body: some View {
        VStack(spacing: 0) {
            Image(systemName: moment.done ? "flame.fill" : "flame").font(.system(size: 17, weight: .semibold))
            Text(moment.known ? String(moment.streak) : "·")
                .font(StreakLook.number(22)).lineLimit(1).minimumScaleFactor(0.6)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(moment.streak > 0 ? "\(moment.streak) \(moment.label), \(moment.short)" : moment.short)
    }
}

struct StreakBar: View {
    let moment: StreakMoment

    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            HStack(spacing: 4) {
                Image(systemName: moment.done ? "flame.fill" : "flame").font(.system(size: 15, weight: .semibold))
                Text(moment.streak > 0 ? "\(moment.streak) \(moment.label)" : moment.known ? moment.start : moment.label).font(StreakLook.title(17))
            }
            .lineLimit(1).minimumScaleFactor(0.8)
            Text(moment.line).font(StreakLook.text(14)).lineLimit(2).minimumScaleFactor(0.85)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .environment(\.layoutDirection, .rightToLeft)
        .accessibilityElement(children: .combine)
    }
}
