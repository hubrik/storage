import SwiftUI

@main
struct WatchApp: App {
  @State private var model = Model()
  @State private var path: [Route] = []
  @Environment(\.scenePhase) private var phase

  var body: some Scene {
    WindowGroup {
      Group {
        if model.signedIn {
          NavigationStack(path: $path) {
            StartScreen()
              .navigationDestination(for: Route.self) { route in
                switch route {
                case .find: FindScreen()
                case .place(let id): PlaceScreen(id: id)
                case .thing(let id): ThingScreen(id: id)
                case .put(let id): PutScreen(id: id)
                }
              }
          }
        } else {
          SignInScreen()
        }
      }
      .environment(model)
      .tint(.cube)
      .onChange(of: phase, initial: true) { _, now in
        if now == .active { Task { await model.wake() } }
      }
      // Someone else's things are not there to go back to.
      .onChange(of: model.signedIn) { _, on in if !on { path = [] } }
    }
  }
}
