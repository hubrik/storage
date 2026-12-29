// What stays on the watch between two times it is opened: the sign-in in the keychain, and the last
// list in a file, so that it shows at once and also without a connection.
import Foundation
import Security

enum Keep {
  private static let item: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: "ist.stor.watch",
    kSecAttrAccount as String: "session",
  ]

  static func session() -> Session? {
    var query = item
    query[kSecReturnData as String] = true
    var found: AnyObject?
    guard SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess, let data = found as? Data
    else { return nil }
    return try? JSONDecoder().decode(Session.self, from: data)
  }

  static func save(_ session: Session?) {
    SecItemDelete(item as CFDictionary)
    guard let session, let data = try? JSONEncoder().encode(session) else { return }
    var new = item
    new[kSecValueData as String] = data
    // Never in a backup, or on another watch.
    new[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    SecItemAdd(new as CFDictionary, nil)
  }

  private static var file: URL {
    URL.applicationSupportDirectory.appending(path: "home.json")
  }

  static func home() -> Home? {
    guard let data = try? Data(contentsOf: file) else { return nil }
    return try? JSONDecoder().decode(Home.self, from: data)
  }

  static func save(_ home: Home?) {
    guard let home, let data = try? JSONEncoder().encode(home) else {
      try? FileManager.default.removeItem(at: file)
      return
    }
    try? FileManager.default.createDirectory(
      at: .applicationSupportDirectory, withIntermediateDirectories: true)
    try? data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
  }

  /// The places things last went to or came from, the last one first.
  static var recent: [String] {
    get { UserDefaults.standard.stringArray(forKey: "recent") ?? [] }
    set { UserDefaults.standard.set(newValue, forKey: "recent") }
  }

  /// Where someone's whole places are, by the id of the place. Only on this watch.
  static var spots: [String: Spot] {
    get {
      UserDefaults.standard.data(forKey: "spots")
        .flatMap { try? JSONDecoder().decode([String: Spot].self, from: $0) } ?? [:]
    }
    set { UserDefaults.standard.set(try? JSONEncoder().encode(newValue), forKey: "spots") }
  }

  /// The question to the phone that has no answer yet.
  static var asks: String {
    get { UserDefaults.standard.string(forKey: "asks") ?? "" }
    set { UserDefaults.standard.set(newValue, forKey: "asks") }
  }
}
