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
