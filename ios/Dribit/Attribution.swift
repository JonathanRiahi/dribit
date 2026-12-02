import Foundation
#if canImport(AdServices)
import AdServices
#endif

/// Did this install come from an Apple Ads ad? (1.0.1, 2.12.2026: so the Apple Ads test can be judged by who comes back,
/// not only by how many installed.)
///
/// Apple's own way, AdServices: the phone makes a one-time token, and Apple's attribution server answers with
/// `attribution: true` and the campaign, ad group and keyword when the download followed a tap on our ad, or `false`.
/// No question to the person: this is not tracking (no device identifier, nothing shared with others), and the token says
/// nothing by itself. The page asks once per device (`ads.attribution` on the bridge) and keeps the answer.
enum Attribution {
    private static let endpoint = URL(string: "https://api-adservices.apple.com/api/v1/")!

    /// The answer for the page: Apple's fields, or `error` with a short reason (the page asks again on a later open).
    static func fetch(_ done: @escaping ([String: Any]) -> Void) {
        let finish: ([String: Any]) -> Void = { result in DispatchQueue.main.async { done(result) } }
        guard let token = makeToken() else { finish(["error": "no token"]); return }
        ask(token: token, triesLeft: 3, finish)
    }

    private static func makeToken() -> String? {
        #if canImport(AdServices)
        if #available(iOS 14.3, *) {
            return try? AAAttribution.attributionToken()
        }
        #endif
        return nil
    }

    /// Apple may need a few seconds after the first launch before it has the record (it answers 404 meanwhile), so up to
    /// three tries, five seconds apart, as Apple's documentation suggests.
    private static func ask(token: String, triesLeft: Int, _ finish: @escaping ([String: Any]) -> Void) {
        var request = URLRequest(url: endpoint, timeoutInterval: 15)
        request.httpMethod = "POST"
        request.setValue("text/plain", forHTTPHeaderField: "Content-Type")
        request.httpBody = Data(token.utf8)
        URLSession.shared.dataTask(with: request) { data, response, error in
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            if status == 200, let data = data,
               let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                finish(clean(json))
            } else if (status == 404 || status == 0 || status >= 500) && triesLeft > 1 {
                DispatchQueue.global().asyncAfter(deadline: .now() + 5) { ask(token: token, triesLeft: triesLeft - 1, finish) }
            } else {
                finish(["error": error.map { _ in "network" } ?? "status \(status)"])
            }
        }.resume()
    }

    /// Only the fields the page uses, as plain values.
    private static func clean(_ json: [String: Any]) -> [String: Any] {
        var out: [String: Any] = ["attribution": (json["attribution"] as? Bool) ?? false]
        for key in ["campaignId", "adGroupId", "keywordId", "adId", "conversionType", "claimType", "countryOrRegion", "clickDate"] {
            if let value = json[key], !(value is NSNull) { out[key] = "\(value)" }
        }
        return out
    }
}
