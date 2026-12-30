import CoreLocation
import Foundation

/// Asks the watch where it is, once at a time, and only while the app is open.
@MainActor
final class Locator: NSObject, CLLocationManagerDelegate {
  private let manager = CLLocationManager()
  private var waiting: [CheckedContinuation<Fix?, Never>] = []

  override init() {
    super.init()
    manager.delegate = self
    manager.desiredAccuracy = kCLLocationAccuracyNearestTenMeters
  }

  var allowed: Bool {
    [.authorizedWhenInUse, .authorizedAlways].contains(manager.authorizationStatus)
  }

  var refused: Bool {
    [.denied, .restricted].contains(manager.authorizationStatus)
  }

  /// Nil when it is not allowed or cannot tell. Asks for permission if that was never asked.
  func fix() async -> Fix? {
    if refused { return nil }
    return await withCheckedContinuation { answer in
      waiting.append(answer)
      guard waiting.count == 1 else { return }
      if allowed { manager.requestLocation() } else { manager.requestWhenInUseAuthorization() }
      // The watch does not always ask, or answer.
      Task {
        try? await Task.sleep(for: .seconds(30))
        finish(nil)
      }
    }
  }

  private func finish(_ fix: Fix?) {
    let all = waiting
    waiting = []
    all.forEach { $0.resume(returning: fix) }
  }

  nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    MainActor.assumeIsolated {
      if waiting.isEmpty { return }
      if allowed { self.manager.requestLocation() } else if refused { finish(nil) }
    }
  }

  nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations all: [CLLocation]) {
    guard let last = all.last, last.horizontalAccuracy >= 0 else { return }
    let fix = Fix(
      spot: Spot(latitude: last.coordinate.latitude, longitude: last.coordinate.longitude),
      off: last.horizontalAccuracy)
    MainActor.assumeIsolated { finish(fix) }
  }

  nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    MainActor.assumeIsolated { finish(nil) }
  }
}
