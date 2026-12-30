// The requests to our server. packages/api/integration/watch.int.test.ts makes the same ones.
import Foundation
#if canImport(FoundationNetworking)
  import FoundationNetworking
#endif

struct Session: Codable {
  let url: String
  let key: String
  let user: String
  var access: String
  var refresh: String
  var expires: Date
}

enum Problem: Error {
  /// The sign-in ended, for example by signing out on the phone.
  case signedOut
  case offline
  /// What our server says about it, in words for customers.
  case refused(String)

  var words: String {
    switch self {
    case .signedOut: return "Open STOR.IST on your iPhone to sign in again."
    case .offline: return "We could not reach STOR.IST. Try again when you have a connection."
    case .refused(let text): return text
    }
  }
}

/// A place in the answer of `places_for_things`.
struct Goal: Decodable {
  let id: String
  let label: String?
}

actor Api {
  private var session: Session
  private let save: @Sendable (Session) -> Void
  private var refreshing: Task<Session, Error>?

  init(_ session: Session, save: @escaping @Sendable (Session) -> Void) {
    self.session = session
    self.save = save
  }

  func home() async throws -> Home {
    try Api.decoder.decode(Home.self, from: await rpc("watch_home", [:]))
  }

  func move(_ thing: String, to place: String) async throws {
    _ = try await rpc("move_own_thing", ["p_item_id": thing, "p_location_id": place])
  }

  func goals(for thing: String) async throws -> [Goal] {
    try Api.decoder.decode([Goal].self, from: await rpc("places_for_things", ["p_ids": [thing]]))
  }

  /// A link to a photo that works for ten minutes.
  func photo(_ path: String) async throws -> URL? {
    struct Signed: Decodable { let signedURL: String }
    let data = try await call("/storage/v1/object/sign/item-photos/\(path)", ["expiresIn": 600])
    let signed = try JSONDecoder().decode(Signed.self, from: data)
    return URL(string: session.url + "/storage/v1" + signed.signedURL)
  }

  // Sign-in ----------------------------------------------------------------------------------------

  private struct Tokens: Decodable {
    struct User: Decodable { let id: String }
    let accessToken: String
    let refreshToken: String
    let expiresIn: Double
    let user: User
  }

  /// Trades the one-time token from the phone for a session that is the watch's own.
  static func signIn(url: String, key: String, token: String) async throws -> Session {
    let data = try await send(
      url + "/auth/v1/verify", key: key, bearer: nil, ["type": "magiclink", "token_hash": token])
    let got = try decoder.decode(Tokens.self, from: data)
    return Session(
      url: url, key: key, user: got.user.id, access: got.accessToken, refresh: got.refreshToken,
      expires: Date().addingTimeInterval(got.expiresIn))
  }

  /// One at a time: a refresh token works once.
  private func fresh() async throws -> Session {
    if session.expires.timeIntervalSinceNow > 60 { return session }
    if let refreshing { return try await refreshing.value }
    let old = session
    let task = Task { () throws -> Session in
      let data: Data
      do {
        data = try await Api.send(
          old.url + "/auth/v1/token?grant_type=refresh_token", key: old.key, bearer: nil,
          ["refresh_token": old.refresh])
      } catch Problem.refused {
        throw Problem.signedOut
      }
      let got = try Api.decoder.decode(Tokens.self, from: data)
      var next = old
      next.access = got.accessToken
      next.refresh = got.refreshToken
      next.expires = Date().addingTimeInterval(got.expiresIn)
      return next
    }
    refreshing = task
    defer { refreshing = nil }
    let next = try await task.value
    session = next
    save(next)
    return next
  }

  // Requests ---------------------------------------------------------------------------------------

  static let decoder: JSONDecoder = {
    let decoder = JSONDecoder()
    decoder.keyDecodingStrategy = .convertFromSnakeCase
    return decoder
  }()

  private func rpc(_ name: String, _ body: [String: Any]) async throws -> Data {
    try await call("/rest/v1/rpc/" + name, body)
  }

  private func call(_ path: String, _ body: [String: Any]) async throws -> Data {
    let now = try await fresh()
    return try await Api.send(now.url + path, key: now.key, bearer: now.access, body)
  }

  private static func send(
    _ address: String, key: String, bearer: String?, _ body: [String: Any]
  ) async throws -> Data {
    guard let url = URL(string: address) else { throw Problem.refused("That did not work.") }
    var request = URLRequest(url: url, timeoutInterval: 20)
    request.httpMethod = "POST"
    request.setValue(key, forHTTPHeaderField: "apikey")
    request.setValue("application/json", forHTTPHeaderField: "content-type")
    if let bearer { request.setValue("Bearer \(bearer)", forHTTPHeaderField: "authorization") }
    request.httpBody = try JSONSerialization.data(withJSONObject: body)
    let data: Data
    let answer: URLResponse
    do {
      (data, answer) = try await URLSession.shared.data(for: request)
    } catch {
      throw Problem.offline
    }
    let status = (answer as? HTTPURLResponse)?.statusCode ?? 0
    if (200..<300).contains(status) { return data }
    if status == 401 && bearer != nil { throw Problem.signedOut }
    struct Said: Decodable {
      let message: String?
      let code: String?
    }
    let said = try? JSONDecoder().decode(Said.self, from: data)
    // The database refuses some things with a 500, and says why. Any other trouble on our side says
    // nothing about the request, or about the sign-in.
    let refused = status < 500 && status != 429 || said?.code?.hasPrefix("P0") == true
    guard refused else { throw Problem.offline }
    throw Problem.refused(said?.message ?? "That did not work. Try again.")
  }
}
