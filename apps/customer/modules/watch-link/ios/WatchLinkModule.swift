import ExpoModulesCore
import WatchConnectivity

/// The phone's end of the link with the watch app (targets/watch/PhoneLink.swift). What to answer is
/// decided in src/lib/watch.ts.
public class WatchLinkModule: Module {
  private let link = Link()

  public func definition() -> ModuleDefinition {
    Name("WatchLink")
    Events("onChange")

    OnCreate {
      self.link.onChange = { [weak self] in
        guard let self else { return }
        self.sendEvent("onChange", self.link.state)
      }
      self.link.start()
    }

    Function("getState") { () -> [String: Any] in
      self.link.state
    }

    /// Replaces what was said before. The watch gets it when it can, also later.
    Function("say") { (context: [String: String]) in
      guard WCSession.isSupported(), WCSession.default.activationState == .activated else { return }
      try WCSession.default.updateApplicationContext(context)
    }
  }
}

private final class Link: NSObject, WCSessionDelegate {
  var onChange: (() -> Void)?
  private let lock = NSLock()
  private var heard: [String: String] = [:]

  /// `ready` once there is a watch with our app on it to talk to.
  var state: [String: Any] {
    guard WCSession.isSupported() else { return ["ready": false, "asks": "", "user": ""] }
    let session = WCSession.default
    let ready =
      session.activationState == .activated && session.isPaired && session.isWatchAppInstalled
    lock.lock()
    defer { lock.unlock() }
    return ["ready": ready, "asks": heard["asks"] ?? "", "user": heard["user"] ?? ""]
  }

  func start() {
    guard WCSession.isSupported() else { return }
    WCSession.default.delegate = self
    WCSession.default.activate()
  }

  private func hear(_ context: [String: Any]) {
    lock.lock()
    heard = context.compactMapValues { $0 as? String }
    lock.unlock()
    onChange?()
  }

  func session(
    _ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?
  ) {
    hear(session.receivedApplicationContext)
  }

  func session(_ session: WCSession, didReceiveApplicationContext context: [String: Any]) {
    hear(context)
  }

  func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
    hear(message)
  }

  func sessionWatchStateDidChange(_ session: WCSession) {
    onChange?()
  }

  func sessionDidBecomeInactive(_ session: WCSession) {}

  /// Another watch is in use now.
  func sessionDidDeactivate(_ session: WCSession) {
    lock.lock()
    heard = [:]
    lock.unlock()
    session.activate()
  }
}
