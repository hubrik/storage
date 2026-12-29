// Which of someone's whole places they are at: their home or their cabin. Rooms are too close together
// for this. The spots are saved with a button, stay on this watch, and are never sent to us.
import Foundation

struct Spot: Codable, Equatable {
  let latitude: Double
  let longitude: Double

  /// In metres, over the globe.
  func distance(to other: Spot) -> Double {
    let rad = Double.pi / 180
    let (a, b) = (latitude * rad, other.latitude * rad)
    let (up, along) = ((b - a) / 2, (other.longitude - longitude) * rad / 2)
    let h = sin(up) * sin(up) + cos(a) * cos(b) * sin(along) * sin(along)
    return 2 * 6_371_000 * asin(min(1, h.squareRoot()))
  }
}

/// Where the watch thinks it is, and how many metres it may be off.
struct Fix: Equatable {
  let spot: Spot
  let off: Double
}

enum Here {
  /// Further off than this says nothing: someone may have allowed only their rough location.
  static let tooRough = 300.0
  /// A yard, a driveway and a parking lot are still there.
  static let near = 150.0

  /// The place someone is at, or nil when it is none of them, or could be two.
  static func place(at fix: Fix, among spots: [String: Spot]) -> String? {
    guard fix.off <= tooRough else { return nil }
    let close = spots
      .map { (id: $0.key, far: $0.value.distance(to: fix.spot)) }
      .filter { $0.far <= near + fix.off }
      .sorted { $0.far < $1.far }
    guard let first = close.first else { return nil }
    if close.count > 1, close[1].far - first.far < fix.off { return nil }
    return first.id
  }
}
