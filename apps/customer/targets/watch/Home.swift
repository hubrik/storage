// What the watch knows: the places someone may see and the things in them, from `watch_home` in the
// database. Which moves are possible is decided there; this only finds and words them.
import Foundation

struct Place: Codable, Identifiable, Hashable {
  let id: String
  let parentId: String?
  let kind: String
  let name: String
  let floor: Int?
  /// "The Millers", or nil for their own.
  let whose: String?
  let canPut: Bool

  /// Things lie loose in it, not put away.
  var isRoom: Bool { ["site", "floor", "locker"].contains(kind) }

  var icon: String {
    switch kind {
    case "site": return "house"
    case "floor": return "square.3.layers.3d"
    case "shelf": return "books.vertical"
    case "bin": return "shippingbox"
    case "spot": return "square.dashed"
    default: return "door.left.hand.closed"
    }
  }
}

struct Thing: Codable, Identifiable, Hashable {
  let id: String
  let name: String
  /// In STOR.IST storage: only to look up.
  let withUs: Bool
  var placeId: String?
  /// The name of its place, also when that is someone's private one.
  var place: String?
  let canMove: Bool
  let tooBig: Bool
  /// Where it goes when it is taken out.
  var outTo: String?
  /// It is out, and this is where it was.
  var backTo: String?
  let photo: String?
}

struct Home: Codable {
  var places: [Place] = []
  var things: [Thing] = []

  private static let order = ["site", "floor", "locker", "shelf", "spot", "bin"]

  func place(_ id: String?) -> Place? {
    places.first { $0.id == id }
  }

  func thing(_ id: String) -> Thing? {
    things.first { $0.id == id }
  }

  /// Straight in a place, or the whole places themselves. Someone who sees only one bin of another
  /// person gets it without what it is in.
  func places(in parent: String?) -> [Place] {
    let known = Set(places.map(\.id))
    return places
      .filter { place in
        guard let parent else { return place.parentId.map { !known.contains($0) } ?? true }
        return place.parentId == parent
      }
      .sorted(by: Home.before)
  }

  /// Areas before shelves before bins, floors from the top down, "Bin 2" before "Bin 10".
  static func before(_ a: Place, _ b: Place) -> Bool {
    let (x, y) = (order.firstIndex(of: a.kind) ?? 9, order.firstIndex(of: b.kind) ?? 9)
    if x != y { return x < y }
    if a.floor != b.floor { return (a.floor ?? 0) > (b.floor ?? 0) }
    return byName(a.name, b.name)
  }

  static func byName(_ a: String, _ b: String) -> Bool {
    a.compare(b, options: [.caseInsensitive, .numeric, .diacriticInsensitive]) == .orderedAscending
  }

  func things(in place: String) -> [Thing] {
    things.filter { $0.placeId == place }.sorted { Home.byName($0.name, $1.name) }
  }

  /// With what is in the places inside it.
  func count(in place: String) -> Int {
    things.filter { $0.placeId == place }.count
      + places.filter { $0.parentId == place }.reduce(0) { $0 + count(in: $1.id) }
  }

  /// "Left shelf, Garage, Home": what a place is in, nearest first.
  func around(_ id: String?) -> String {
    var names: [String] = []
    var next = place(place(id)?.parentId)
    while let place = next, names.count < 10 {
      names.append(place.name)
      next = self.place(place.parentId)
    }
    return names.joined(separator: ", ")
  }

  /// The whole place it is in: "Home". Itself, when it is one.
  func whole(_ id: String?) -> Place? {
    guard var top = place(id) else { return nil }
    while let up = place(top.parentId) { top = up }
    return top
  }

  /// Homes and other addresses, to tell apart by where someone is.
  var addresses: [Place] {
    places(in: nil).filter { $0.kind == "site" }
  }

  /// Bins, shelves and spots used last, only the ones at one address when that is known.
  func used(_ recent: [String], at address: String?) -> [Place] {
    Array(
      recent.compactMap { place($0) }
        .filter { !$0.isRoom && (address == nil || whole($0.id)?.id == address) }
        .prefix(3))
  }

  /// Taken out, and not put back yet.
  var out: [Thing] {
    things.filter { $0.backTo != nil }.sorted { Home.byName($0.name, $1.name) }
  }

  func whereIs(_ thing: Thing) -> String {
    if thing.withUs { return "In STOR.IST storage" }
    if let back = place(thing.backTo) { return "Out of \(back.name)" }
    return thing.place ?? "In no place yet"
  }

  /// Every word has to be in the name or in where it is, so "tent garage" finds the tent there.
  func find(_ text: String) -> [Thing] {
    let words = text.split(separator: " ").map(String.init)
    return things
      .filter { thing in
        let all = [thing.name, whereIs(thing), around(thing.placeId)].joined(separator: " ")
        return words.allSatisfy {
          all.range(of: $0, options: [.caseInsensitive, .diacriticInsensitive]) != nil
        }
      }
      .sorted { Home.byName($0.name, $1.name) }
  }

  /// How it stands after a move, until the database has said so.
  mutating func moved(_ id: String, to place: Place) {
    guard let i = things.firstIndex(where: { $0.id == id }) else { return }
    let from = self.place(things[i].placeId)
    let wasAway = from.map { !$0.isRoom } ?? false
    things[i].backTo = place.isRoom && wasAway ? from?.id : nil
    let top = whole(place.id) ?? place
    things[i].outTo = place.isRoom || !top.isRoom ? nil : top.id
    things[i].placeId = place.id
    things[i].place = place.name
  }
}
