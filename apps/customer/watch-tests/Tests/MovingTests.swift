import XCTest

/// In the simulator, with stand-in.mjs as the server.
final class MovingTests: XCTestCase {
  private let app = XCUIApplication()

  override func setUp() {
    continueAfterFailure = false
  }

  private func open(signedIn: Bool = true, token: String = "once") {
    app.launchEnvironment["STORIST_TEST_URL"] = "http://127.0.0.1:55396"
    if signedIn { app.launchEnvironment["STORIST_TEST_TOKEN"] = token }
    app.launch()
    // The first connection of a watch that has just started can take a while.
    if signedIn { _ = app.staticTexts["Find a thing"].waitForExistence(timeout: 90) }
  }

  private func picture(_ name: String) {
    let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
    shot.name = name
    shot.lifetime = .keepAlways
    add(shot)
  }

  /// Any part of the screen whose words start like this. A list only has the rows that show, so it
  /// looks further down, then further up.
  private func find(_ words: String, file: StaticString = #filePath, line: UInt = #line) -> XCUIElement {
    let found = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", words))
      .firstMatch
    _ = found.waitForExistence(timeout: 20)
    for _ in 0..<4 where !found.exists { app.swipeUp(velocity: .slow) }
    for _ in 0..<8 where !found.exists { app.swipeDown(velocity: .slow) }
    if !found.exists { picture("missing") }
    XCTAssert(found.exists, "\(words) is not on the screen", file: file, line: line)
    return found
  }

  private func tap(_ words: String, file: StaticString = #filePath, line: UInt = #line) {
    let found = find(words, file: file, line: line)
    let button = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", words)).firstMatch
    let target = button.exists ? button : found
    // The watch does not take a tap on a row that is half off the screen.
    let bottom = app.frame.height * 0.85
    for _ in 0..<4 where target.frame.midY > bottom { app.swipeUp(velocity: .slow) }
    target.tap()
  }

  func testTakesOutAndPutsBack() {
    open()
    _ = find("Find a thing")
    _ = find("Garage")
    picture("1-start")
    tap("Garage")
    tap("Left shelf")
    tap("Bin 3")
    _ = find("Tent")
    picture("2-bin")
    tap("Tent")
    _ = find("Take it out")
    picture("3-thing")
    tap("Take it out")
    _ = find("Put back in Bin 3")
    picture("4-taken-out")
    for _ in 0..<4 { app.navigationBars.buttons.firstMatch.tap() }
    _ = find("Out now")
    picture("5-out-now")
    _ = find("Used last")
    _ = find("Bin 3")
    tap("Tent")
    tap("Put back in Bin 3")
    _ = find("It is back in Bin 3")
    picture("6-back")
  }

  func testMovesAndPutsIn() {
    open()
    tap("Find a thing")
    _ = find("Camping stove")
    picture("7-find")
    tap("Camping stove")
    tap("Move it")
    _ = find("Bin 1")
    picture("8-where-to")
    tap("Bin 2")
    _ = find("Bin 2 is full")
    picture("9-refused")
    tap("Move it")
    tap("Bin 1,")
    _ = find("It is in Bin 1 now")
    for _ in 0..<2 { app.navigationBars.buttons.firstMatch.tap() }
    tap("Crawlspace")
    tap("Bin 1")
    tap("Put something in")
    _ = find("Fishing rod")
    picture("10-what-goes-in")
    tap("Fishing rod")
    _ = find("In here")
    _ = find("Fishing rod")
    picture("11-in")
  }

  /// Two addresses, and the watch says it is at the one that was just saved.
  func testKnowsWhichAddress() {
    open(token: "two")
    _ = find("Cabin")
    tap("Home")
    tap("I am here now")
    _ = find("Forget where this is")
    picture("13-here-now")
    app.navigationBars.buttons.firstMatch.tap()
    _ = find("You are at Home")
    _ = find("Garage")
    picture("14-at-home")
    _ = find("Other places")
    _ = find("Cabin")
  }

  func testWaitsForThePhone() {
    open(signedIn: false)
    _ = find("Open STOR.IST on your iPhone")
    picture("12-sign-in")
  }
}
