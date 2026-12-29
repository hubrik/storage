// Talks with the iPhone app (modules/watch-link there). Both sides keep one small state that the other
// gets when it can: the watch says that it wants to sign in, the phone answers with a one-time token.
import Foundation
import WatchConnectivity

/// What the phone says: who is signed in there, and the answer to our question.
struct FromPhone {
  /// Empty when nobody is.
  let user: String
  let answers: String?
  let url: String?
  let key: String?
  let token: String?

  init?(_ context: [String: Any]) {
    guard let user = context["user"] as? String else { return nil }
    self.user = user
    answers = context["answers"] as? String
    url = context["url"] as? String
    key = context["key"] as? String
    token = context["token"] as? String
  }
}

final class PhoneLink: NSObject, WCSessionDelegate {
  /// On the main thread.
  var onHear: (@MainActor (FromPhone) -> Void)?
  private var state: [String: Any] = [:]

  /// Also to listen again to what the phone said last.
  @MainActor func start() {
    let session = WCSession.default
    guard WCSession.isSupported() else { return }
    if session.activationState == .activated {
      hear(session.receivedApplicationContext)
      send()
    } else {
      session.delegate = self
      session.activate()
    }
  }

  /// `asks` is a new id for each question, or empty when we are signed in.
  @MainActor func say(asks: String, user: String) {
    state = ["asks": asks, "user": user]
    send()
  }

  @MainActor private func send() {
    let session = WCSession.default
    guard !state.isEmpty, session.activationState == .activated else { return }
    try? session.updateApplicationContext(state)
    // This also starts the iPhone app in the background, when it is near.
    if state["asks"] as? String != "", session.isReachable {
      session.sendMessage(state, replyHandler: nil, errorHandler: { _ in })
    }
  }

  private func hear(_ context: [String: Any]) {
    guard let heard = FromPhone(context) else { return }
    Task { @MainActor in self.onHear?(heard) }
  }

  func session(
    _ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?
  ) {
    hear(session.receivedApplicationContext)
    Task { @MainActor in self.send() }
  }

  func sessionReachabilityDidChange(_ session: WCSession) {
    Task { @MainActor in self.send() }
  }

  func session(_ session: WCSession, didReceiveApplicationContext context: [String: Any]) {
    hear(context)
  }
}
