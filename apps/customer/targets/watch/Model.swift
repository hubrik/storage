import Foundation
import Observation
import WatchKit

@MainActor @Observable
final class Model {
  private(set) var signedIn = false
  private(set) var home = Home()
  /// Nothing to show yet, and on its way.
  private(set) var loading = false
  /// Why the list could not be loaded again, or why signing in did not work.
  private(set) var problem: String?
  /// Signing in with what the phone sent.
  private(set) var signingIn = false

  /// The last places something went to or came from.
  private(set) var recent = Keep.recent
  /// Where the whole places are, as far as someone has said so.
  private(set) var spots = Keep.spots
  /// The whole place someone is at now.
  private(set) var here: String?

  @ObservationIgnored private let locator = Locator()
  @ObservationIgnored private var api: Api?
  @ObservationIgnored private var user = ""
  @ObservationIgnored private let link = PhoneLink()
  @ObservationIgnored private var testing = false
  /// Goes up with each move, so that a list asked for before it does not undo it on the screen.
  @ObservationIgnored private var moves = 0

  init() {
    if let session = Keep.session() {
      use(session)
      home = Keep.home() ?? Home()
    }
    link.onHear = { [weak self] heard in self?.hear(heard) }
    #if DEBUG
      testing = startTest()
      if testing { return }
    #endif
    if !signedIn && Keep.asks.isEmpty { Keep.asks = UUID().uuidString }
    link.start()
    tell()
  }

  private func use(_ session: Session) {
    api = Api(session, save: { Keep.save($0) })
    user = session.user
    signedIn = true
  }

  private func tell() {
    link.say(asks: signedIn ? "" : Keep.asks, user: user)
  }

  /// Asks the phone again, with a new question: the answer to the last one may be too old.
  func ask() {
    problem = nil
    Keep.asks = UUID().uuidString
    tell()
  }

  private func signOut() {
    Keep.save(nil as Session?)
    Keep.save(nil as Home?)
    forgetPlaces()
    api = nil
    user = ""
    home = Home()
    problem = nil
    signedIn = false
    ask()
  }

  private func forgetPlaces() {
    Keep.recent = []
    Keep.spots = [:]
    recent = []
    spots = [:]
    here = nil
  }

  private func hear(_ heard: FromPhone) {
    if signedIn {
      if heard.user != user { signOut() }
      return
    }
    guard !signingIn, heard.answers == Keep.asks, let url = heard.url, let key = heard.key,
      let token = heard.token
    else { return }
    Task { await signIn(url: url, key: key, token: token) }
  }

  private func signIn(url: String, key: String, token: String) async {
    signingIn = true
    problem = nil
    defer { signingIn = false }
    do {
      let session = try await tried(3) { try await Api.signIn(url: url, key: key, token: token) }
      Keep.save(session)
      Keep.asks = ""
      use(session)
      tell()
      await load()
    } catch Problem.offline {
      // The token is still good: it is tried again when the app is opened, or with the button.
      problem = words(Problem.offline)
    } catch {
      ask()
    }
  }

  /// A watch that just woke up is often without a connection for a few seconds.
  private func tried<T>(_ times: Int, _ work: () async throws -> T) async throws -> T {
    for time in 1..<times {
      do { return try await work() } catch Problem.offline { try await Task.sleep(for: .seconds(2 * time)) }
    }
    return try await work()
  }

  /// When the app comes on the screen.
  func wake() async {
    if signedIn {
      // Where someone is can take a while, and the list does not wait for it.
      Task { await lookAround() }
      await load()
    } else if !testing {
      link.start()
    }
  }

  /// Which place this is. Only once a spot is saved, so that nobody is asked for their location before.
  private func lookAround() async {
    guard !spots.isEmpty, home.addresses.count > 1, let fix = await whereNow() else {
      here = nil
      return
    }
    here = Here.place(at: fix, among: spots)
  }

  private func whereNow() async -> Fix? {
    #if DEBUG
      if testing { return Fix(spot: Spot(latitude: 49.5, longitude: -117.3), off: 20) }
    #endif
    return await locator.fix()
  }

  /// "I am here now". Returns what went wrong, or nil.
  func saveSpot(_ place: Place) async -> String? {
    guard let fix = await whereNow(), fix.off <= Here.tooRough else {
      return locator.refused
        ? "Turn on location for STOR.IST in the Settings of your watch, under Privacy & Security."
        : "Your watch cannot tell where you are. Try again near a window."
    }
    spots[place.id] = fix.spot
    Keep.spots = spots
    here = Here.place(at: fix, among: spots)
    return nil
  }

  func forgetSpot(_ place: Place) {
    spots[place.id] = nil
    Keep.spots = spots
    if here == place.id { here = nil }
  }

  func load() async {
    guard let api else { return }
    let before = moves
    loading = true
    defer { loading = false }
    do {
      let new = try await api.home()
      // Signed out, or someone else, or moved in the meantime.
      guard self.api === api, before == moves else { return }
      home = new
      problem = nil
      Keep.save(new)
    } catch Problem.signedOut {
      if self.api === api { signOut() }
    } catch {
      problem = words(error)
    }
  }

  /// Returns what went wrong, or nil.
  func move(_ thing: Thing, to placeId: String) async -> String? {
    guard let api, let place = home.place(placeId) else { return "That place is not there any more." }
    do {
      try await api.move(thing.id, to: placeId)
      guard self.api === api else { return nil }
      moves += 1
      home.moved(thing.id, to: place)
      Keep.save(home)
      let used = [placeId, thing.placeId].compactMap { home.place($0) }
        .filter { $0.kind != "site" }.map(\.id)
      recent = Array((used + recent.filter { !used.contains($0) }).prefix(8))
      Keep.recent = recent
      WKInterfaceDevice.current().play(.success)
      // The database knows best where it can go now.
      Task { await load() }
      return nil
    } catch {
      WKInterfaceDevice.current().play(.failure)
      if case Problem.signedOut = error { if self.api === api { signOut() } }
      return words(error)
    }
  }

  /// Where a thing can go, the last used places first.
  func goals(for thing: Thing) async throws -> [Place] {
    guard let api else { return [] }
    let goals = try await api.goals(for: thing.id)
    let open = Set(goals.map(\.id))
    let fits = home.places.filter {
      open.contains($0.id) && $0.canPut && $0.id != thing.placeId && !($0.kind == "bin" && thing.tooBig)
    }
    let recent = self.recent.compactMap { id in fits.first { $0.id == id } }.prefix(3)
    // Bins and shelves are what most things go in.
    let rest = fits.filter { place in !recent.contains(place) }.sorted {
      let (a, b) = (rank($0), rank($1))
      return a != b ? a < b : Home.byName($0.name, $1.name)
    }
    return Array(recent) + rest
  }

  private func rank(_ place: Place) -> Int {
    ["bin": 0, "shelf": 1, "spot": 2][place.kind] ?? 3
  }

  func photo(_ path: String) async -> URL? {
    try? await api?.photo(path)
  }

  func words(_ error: Error) -> String {
    (error as? Problem)?.words ?? "That did not work. Try again."
  }

  #if DEBUG
    /// The tests in the simulator have no phone: they sign in with a token from a stand-in server.
    private func startTest() -> Bool {
      let given = ProcessInfo.processInfo.environment
      guard let url = given["STORIST_TEST_URL"] else { return false }
      Keep.save(nil as Session?)
      Keep.save(nil as Home?)
      forgetPlaces()
      signedIn = false
      home = Home()
      if given["STORIST_TEST_TOKEN"] != nil {
        Task { await signIn(url: url, key: "test", token: given["STORIST_TEST_TOKEN"] ?? "") }
      }
      return true
    }
  #endif
}
