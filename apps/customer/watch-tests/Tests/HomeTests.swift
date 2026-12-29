import XCTest

final class HomeTests: XCTestCase {
  private func place(_ id: String, in parent: String?, _ kind: String, _ name: String, floor: Int? = nil)
    -> Place
  {
    Place(id: id, parentId: parent, kind: kind, name: name, floor: floor, whose: nil, canPut: true)
  }

  private func thing(_ name: String, in place: String?, withUs: Bool = false) -> Thing {
    Thing(
      id: name, name: name, withUs: withUs, placeId: place, place: nil, canMove: !withUs, tooBig: false,
      outTo: nil, backTo: nil, photo: nil)
  }

  private lazy var home = Home(
    places: [
      place("home", in: nil, "site", "Home"),
      place("up", in: "home", "floor", "Upstairs", floor: 2),
      place("down", in: "home", "floor", "Ground floor", floor: 1),
      place("garage", in: "down", "locker", "Garage"),
      place("bin10", in: "garage", "bin", "Bin 10"),
      place("bin2", in: "garage", "bin", "Bin 2"),
      place("shelf", in: "garage", "shelf", "Shelf"),
      place("theirs", in: "hidden", "bin", "Sam's bin"),
    ],
    things: [
      thing("Café table", in: "garage"), thing("Tent", in: "bin2"), thing("Piano", in: nil, withUs: true),
    ])

  func testPlacesInTheirOrder() {
    XCTAssertEqual(home.places(in: "home").map(\.id), ["up", "down"])
    XCTAssertEqual(home.places(in: "garage").map(\.id), ["shelf", "bin2", "bin10"])
    XCTAssertEqual(home.places(in: nil).map(\.id), ["home", "theirs"])
    XCTAssertEqual(home.around("bin2"), "Garage, Ground floor, Home")
    XCTAssertEqual(home.count(in: "home"), 2)
  }

  func testFinding() {
    XCTAssertEqual(home.find("cafe").map(\.name), ["Café table"])
    XCTAssertEqual(home.find("tent garage").map(\.name), ["Tent"])
    XCTAssertEqual(home.find("tent upstairs"), [])
    XCTAssertEqual(home.find("").count, 3)
    XCTAssertEqual(home.whereIs(home.thing("Piano")!), "In STOR.IST storage")
  }

  func testUsedLast() {
    var two = home
    two.places += [place("cabin", in: nil, "site", "Cabin"), place("bin20", in: "cabin", "bin", "Bin 20")]
    XCTAssertEqual(two.whole("bin2")?.id, "home")
    XCTAssertEqual(two.whole("cabin")?.id, "cabin")
    XCTAssertEqual(two.addresses.map(\.id), ["cabin", "home"])
    let recent = ["bin20", "garage", "gone", "bin10", "bin2", "shelf"]
    XCTAssertEqual(two.used(recent, at: nil).map(\.id), ["bin20", "bin10", "bin2"])
    XCTAssertEqual(two.used(recent, at: "home").map(\.id), ["bin10", "bin2", "shelf"])
    XCTAssertEqual(two.used(recent, at: "cabin").map(\.id), ["bin20"])
  }

  func testWhereSomeoneIs() {
    let home = Spot(latitude: 49.5, longitude: -117.3)
    // A thousandth of a degree north is 111 metres.
    let yard = Spot(latitude: 49.501, longitude: -117.3)
    let shop = Spot(latitude: 49.51, longitude: -117.3)
    let cabin = Spot(latitude: 49.9, longitude: -117.0)
    XCTAssertEqual(home.distance(to: yard), 111, accuracy: 1)
    let spots = ["home": home, "cabin": cabin]
    XCTAssertEqual(Here.place(at: Fix(spot: yard, off: 20), among: spots), "home")
    XCTAssertNil(Here.place(at: Fix(spot: shop, off: 20), among: spots))
    XCTAssertNil(Here.place(at: Fix(spot: home, off: 3000), among: spots))
    XCTAssertNil(Here.place(at: Fix(spot: home, off: 20), among: [:]))
    // A neighbour's place: close by the nearest one wins, unless the watch is not that sure.
    let both = ["home": home, "next": yard]
    XCTAssertEqual(Here.place(at: Fix(spot: home, off: 20), among: both), "home")
    XCTAssertNil(Here.place(at: Fix(spot: home, off: 200), among: both))
  }

  func testOutAndBack() {
    home.moved("Tent", to: home.place("home")!)
    XCTAssertEqual(home.out.map(\.name), ["Tent"])
    XCTAssertEqual(home.whereIs(home.thing("Tent")!), "Out of Bin 2")
    home.moved("Tent", to: home.place("bin2")!)
    XCTAssertEqual(home.out, [])
    XCTAssertEqual(home.thing("Tent")?.outTo, "home")
    // Loose in the garage before, so there is nothing to put it back in.
    home.moved("Café table", to: home.place("home")!)
    XCTAssertEqual(home.out, [])
  }
}
