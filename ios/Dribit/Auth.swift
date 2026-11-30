import AuthenticationServices
import UIKit

/// 0.46 accounts: signing in from the iPhone app, for the web app's "save your progress" (the page asks through the
/// bridge, see `auth.apple` and `auth.web` in WebViewController.swift).
///  - Sign in with Apple: the phone's own sheet. The page passes a one-time nonce; Apple puts it in the token, and the
///    server checks it there.
///  - Google (or any page that signs in on the web): the phone's secure browser sheet (ASWebAuthenticationSession). It
///    opens Google's page; our server sends the answer back to dribit://signin, which closes the sheet and hands the
///    address to the page. Google refuses to sign in inside the app's own web view, so this sheet is the way.
final class Auth: NSObject {
    static let shared = Auth()

    private weak var window: UIWindow?
    private var appleDone: (([String: Any]?, String?) -> Void)?
    private var webSession: ASWebAuthenticationSession?

    // MARK: Sign in with Apple

    func apple(nonce: String, from window: UIWindow?, done: @escaping ([String: Any]?, String?) -> Void) {
        guard appleDone == nil else { done(nil, "busy"); return }
        self.window = window
        appleDone = done
        let request = ASAuthorizationAppleIDProvider().createRequest()
        request.requestedScopes = [.fullName, .email]
        request.nonce = nonce
        let controller = ASAuthorizationController(authorizationRequests: [request])
        controller.delegate = self
        controller.presentationContextProvider = self
        controller.performRequests()
    }

    private func finishApple(_ result: [String: Any]?, _ error: String?) {
        let done = appleDone
        appleDone = nil
        DispatchQueue.main.async { done?(result, error) }
    }

    // MARK: A sign-in page in the phone's secure browser sheet

    func web(url: URL, scheme: String, from window: UIWindow?, done: @escaping (String?, String?) -> Void) {
        guard webSession == nil else { done(nil, "busy"); return }
        self.window = window
        let session = ASWebAuthenticationSession(url: url, callbackURLScheme: scheme) { [weak self] callback, error in
            DispatchQueue.main.async {
                self?.webSession = nil
                if let callback = callback {
                    done(callback.absoluteString, nil)
                } else if let e = error as? ASWebAuthenticationSessionError, e.code == .canceledLogin {
                    done(nil, "cancelled")
                } else {
                    done(nil, "failed: \((error as NSError?)?.code ?? 0)")
                }
            }
        }
        session.presentationContextProvider = self
        // the Safari sign-in the person already has (Google remembers them), not a fresh private one
        session.prefersEphemeralWebBrowserSession = false
        webSession = session
        if !session.start() {
            webSession = nil
            done(nil, "failed: did not start")
        }
    }
}

extension Auth: ASAuthorizationControllerDelegate {
    func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let tokenData = credential.identityToken, let token = String(data: tokenData, encoding: .utf8) else {
            finishApple(nil, "failed: no token")
            return
        }
        var result: [String: Any] = ["idToken": token]
        if let codeData = credential.authorizationCode, let code = String(data: codeData, encoding: .utf8) { result["code"] = code }
        // the name comes only the first time this person signs in to the app; the page sends it on to the server
        if let first = credential.fullName?.givenName, !first.isEmpty { result["first"] = first }
        if let last = credential.fullName?.familyName, !last.isEmpty { result["last"] = last }
        finishApple(result, nil)
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        let code = (error as? ASAuthorizationError)?.code
        finishApple(nil, code == .canceled ? "cancelled" : "failed: \((error as NSError).code)")
    }
}

extension Auth: ASAuthorizationControllerPresentationContextProviding, ASWebAuthenticationPresentationContextProviding {
    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        window ?? UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first ?? ASPresentationAnchor()
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        window ?? UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first ?? ASPresentationAnchor()
    }
}
