import SwiftUI

enum Route: Hashable {
  case find
  case place(String)
  case thing(String)
  case put(String)
}

/// Until the phone has signed the watch in.
struct SignInScreen: View {
  @Environment(Model.self) private var model

  var body: some View {
    ScrollView {
      VStack(spacing: 10) {
        Cube(width: 34)
        if model.signingIn {
          Text("Signing in…").font(.headline)
          ProgressView()
        } else {
          if let problem = model.problem {
            Text(problem).font(.headline)
          } else {
            Text("Open STOR.IST on your iPhone").font(.headline)
            Text("Sign in there, and keep it near. Your watch follows by itself.")
              .font(.footnote).foregroundStyle(Color.soft)
          }
          Button("Try again") { model.ask() }
        }
      }
      .multilineTextAlignment(.center)
      .foregroundStyle(Color.ivory)
      .frame(maxWidth: .infinity)
    }
  }
}

struct StartScreen: View {
  @Environment(Model.self) private var model

  /// The whole place someone is at. With only one there is nothing to choose first.
  private var here: Place? {
    let whole = model.home.places(in: nil)
    return whole.count == 1 ? whole.first : model.home.place(model.here)
  }

  var body: some View {
    let here = self.here
    let others = model.home.places(in: nil).filter { $0.id != here?.id }
    let used = model.home.used(model.recent, at: here?.id)
    List {
      NavigationLink(value: Route.find) { Line(name: "Find a thing", icon: "magnifyingglass") }
      if let problem = model.problem { Wrong(text: problem) }
      if !model.home.out.isEmpty {
        Section("Out now") { ThingLines(things: model.home.out) }
      }
      if !used.isEmpty {
        Section("Used last") { lines(used, around: true) }
      }
      if let here {
        Section(others.isEmpty ? "My places" : "You are at \(here.name)") {
          lines(model.home.places(in: here.id) + [here])
        }
      }
      if !others.isEmpty {
        Section(here == nil ? "My places" : "Other places") {
          lines(others)
          if model.spots.isEmpty, model.home.addresses.count > 1 {
            Text("Open one and tap I am here now. Then it shows first whenever you are there.")
              .font(.footnote).foregroundStyle(Color.soft)
          }
        }
      }
      if here != nil || !others.isEmpty {
        EmptyView()
      } else if model.loading {
        ProgressView()
      } else if model.problem == nil {
        Text("Add your places and things on your iPhone. Then you can move them from here.")
          .font(.footnote).foregroundStyle(Color.soft)
      }
    }
    .navigationTitle("STOR.IST")
    .onPine()
    .refreshable { await model.wake() }
  }

  private func lines(_ places: [Place], around: Bool = false) -> some View {
    ForEach(places) { place in
      NavigationLink(value: Route.place(place.id)) {
        Line(
          name: place.name, detail: around ? model.home.around(place.id) : place.whose ?? "",
          icon: place.icon, count: model.home.count(in: place.id))
      }
    }
  }
}

/// Things to open. Swipe one to take it out or put it back at once.
struct ThingLines: View {
  @Environment(Model.self) private var model
  let things: [Thing]
  /// Not in the list of the place they are in.
  var showsPlace = true
  @State private var wrong: String?

  var body: some View {
    ForEach(things) { thing in
      NavigationLink(value: Route.thing(thing.id)) {
        Line(name: thing.name, detail: showsPlace ? model.home.whereIs(thing) : "")
      }
      .swipeActions(edge: .trailing) {
        if let back = thing.backTo {
          Button("Put back", systemImage: "tray.and.arrow.down") { go(thing, back) }.tint(.cube)
        } else if let out = thing.outTo {
          Button("Take out", systemImage: "tray.and.arrow.up") { go(thing, out) }.tint(.cube)
        }
      }
    }
    .alert(wrong ?? "", isPresented: .constant(wrong != nil)) { Button("OK") { wrong = nil } }
  }

  private func go(_ thing: Thing, _ place: String) {
    Task { wrong = await model.move(thing, to: place) }
  }
}

struct FindScreen: View {
  @Environment(Model.self) private var model
  @State private var text = ""

  var body: some View {
    let found = model.home.find(text)
    List {
      if found.isEmpty {
        Text(text.isEmpty ? "Nothing on your list yet." : "Nothing found for “\(text)”.")
          .foregroundStyle(Color.soft)
      }
      ThingLines(things: found)
    }
    .searchable(text: $text, prompt: "Say or type it")
    .navigationTitle("Find")
    .onPine()
  }
}

struct PlaceScreen: View {
  @Environment(Model.self) private var model
  let id: String

  var body: some View {
    let place = model.home.place(id)
    let inside = model.home.places(in: id)
    let things = model.home.things(in: id)
    List {
      if place?.canPut == true {
        NavigationLink(value: Route.put(id)) { Line(name: "Put something in", icon: "plus") }
      }
      ForEach(inside) { place in
        NavigationLink(value: Route.place(place.id)) {
          Line(name: place.name, icon: place.icon, count: model.home.count(in: place.id))
        }
      }
      if !things.isEmpty {
        Section("In here") { ThingLines(things: things, showsPlace: false) }
      } else if inside.isEmpty {
        Text(place == nil ? "This place is not there any more." : "Nothing in here yet.")
          .foregroundStyle(Color.soft)
      }
      // With one address there is nothing to tell apart.
      if let place, place.kind == "site", model.home.addresses.count > 1 { SpotLines(place: place) }
    }
    .navigationTitle(place?.name ?? "")
    .onPine()
  }
}

/// What goes in a place: what is out comes first.
/// Tells the watch where a whole place is, so that it shows first there.
struct SpotLines: View {
  @Environment(Model.self) private var model
  let place: Place
  @State private var busy = false
  @State private var wrong: String?

  var body: some View {
    Section {
      if model.spots[place.id] == nil {
        Button {
          busy = true
          Task {
            wrong = await model.saveSpot(place)
            busy = false
          }
        } label: {
          HStack {
            Line(name: "I am here now", icon: "location")
            if busy {
              Spacer(minLength: 0)
              ProgressView().frame(width: 20)
            }
          }
        }
        .disabled(busy)
      } else {
        Button { model.forgetSpot(place) } label: { Line(name: "Forget where this is", icon: "location.slash") }
      }
      if let wrong { Wrong(text: wrong) }
    } footer: {
      Text(
        model.spots[place.id] == nil
          ? "Then it shows first whenever you are here. Your location stays on this watch."
          : "It shows first whenever you are here.")
    }
  }
}

struct PutScreen: View {
  @Environment(Model.self) private var model
  @Environment(\.dismiss) private var dismiss
  let id: String
  @State private var text = ""
  @State private var going: String?
  @State private var wrong: String?

  var body: some View {
    let place = model.home.place(id)
    let all = model.home.find(text).filter {
      $0.canMove && $0.placeId != id && !(place?.kind == "bin" && $0.tooBig)
    }
    List {
      if let wrong { Wrong(text: wrong).padding(.horizontal, 4) }
      let out = all.filter { $0.backTo != nil }
      if !out.isEmpty { Section("Out now") { lines(out) } }
      let rest = all.filter { $0.backTo == nil }
      if !rest.isEmpty { Section(out.isEmpty ? "" : "Everything else") { lines(rest) } }
      if all.isEmpty { Text("Nothing to put in here.").foregroundStyle(Color.soft) }
    }
    .searchable(text: $text, prompt: "Say or type it")
    .navigationTitle("What goes in?")
    .onPine()
  }

  private func lines(_ things: [Thing]) -> some View {
    ForEach(things) { thing in
      Button {
        going = thing.id
        Task {
          wrong = await model.move(thing, to: id)
          going = nil
          if wrong == nil { dismiss() }
        }
      } label: {
        HStack {
          Line(name: thing.name, detail: model.home.whereIs(thing))
          if going == thing.id {
            Spacer(minLength: 0)
            ProgressView().frame(width: 20)
          }
        }
      }
      .disabled(going != nil)
    }
  }
}

struct ThingScreen: View {
  @Environment(Model.self) private var model
  let id: String
  @State private var busy = false
  @State private var wrong: String?
  @State private var said: String?
  @State private var moving = false
  @State private var photo: URL?

  var body: some View {
    ScrollView {
      if let thing = model.home.thing(id) {
        VStack(alignment: .leading, spacing: 8) {
          // Small, so that the button below shows without scrolling.
          HStack(spacing: 8) {
            if let photo {
              AsyncImage(url: photo) { $0.resizable().scaledToFill() } placeholder: { Color.card }
                .frame(width: 48, height: 48)
                .clipShape(RoundedRectangle(cornerRadius: 10))
                .accessibilityHidden(true)
            }
            VStack(alignment: .leading, spacing: 1) {
              Text(thing.name).font(.headline).foregroundStyle(Color.ivory)
              place(thing)
            }
          }
          .padding(.horizontal, 4)
          if let said { Text(said).font(.footnote).foregroundStyle(Color.ivory).padding(.horizontal, 4) }
          if let wrong { Wrong(text: wrong).padding(.horizontal, 4) }
          buttons(thing)
        }
        .task(id: thing.photo) {
          if let path = thing.photo { photo = await model.photo(path) }
        }
        .sheet(isPresented: $moving) {
          MoveScreen(thing: thing) { goal in go(thing, goal.id, "It is in \(goal.name) now.") }
        }
      } else {
        Text("This is not on your list any more.").foregroundStyle(Color.soft)
      }
    }
    .onPine()
  }

  @ViewBuilder private func place(_ thing: Thing) -> some View {
    let around = model.home.around(thing.placeId)
    VStack(alignment: .leading, spacing: 1) {
      Text(model.home.whereIs(thing)).foregroundStyle(Color.ivory)
      if thing.backTo == nil, !around.isEmpty {
        Text(around).font(.footnote).foregroundStyle(Color.soft)
      }
    }
  }

  @ViewBuilder private func buttons(_ thing: Thing) -> some View {
    if let back = model.home.place(thing.backTo) {
      Act(label: "Put back in \(back.name)", icon: "tray.and.arrow.down", busy: busy) {
        go(thing, back.id, "It is back in \(back.name).")
      }
    } else if let out = thing.outTo {
      Act(label: "Take it out", icon: "tray.and.arrow.up", busy: busy) {
        go(thing, out, "Tap Put back when you are done with it.")
      }
    }
    if thing.canMove {
      Act(
        label: thing.placeId == nil ? "Put it in a place" : "Move it", icon: "arrow.right",
        main: thing.backTo == nil && thing.outTo == nil, busy: busy
      ) { moving = true }
    } else {
      Text(
        thing.withUs
          ? "To get it back, open STOR.IST on your iPhone."
          : "You can look at this one, but not move it."
      )
      .font(.footnote).foregroundStyle(Color.soft)
    }
  }

  private func go(_ thing: Thing, _ place: String, _ done: String) {
    busy = true
    wrong = nil
    said = nil
    Task {
      wrong = await model.move(thing, to: place)
      if wrong == nil { said = done }
      busy = false
    }
  }
}

struct MoveScreen: View {
  @Environment(Model.self) private var model
  @Environment(\.dismiss) private var dismiss
  let thing: Thing
  let onPick: (Place) -> Void
  @State private var goals: [Place]?
  @State private var wrong: String?

  var body: some View {
    NavigationStack {
      List {
        if let wrong {
          Wrong(text: wrong)
          Button("Try again") { Task { await load() } }
        } else if let goals {
          if goals.isEmpty {
            Text("There is no other place for it yet. Add one on your iPhone.").foregroundStyle(Color.soft)
          }
          ForEach(goals) { goal in
            Button {
              onPick(goal)
              dismiss()
            } label: {
              Line(name: goal.name, detail: model.home.around(goal.id), icon: goal.icon)
            }
          }
        } else {
          ProgressView()
        }
      }
      .navigationTitle("Where to?")
      .onPine()
    }
    .task { await load() }
  }

  private func load() async {
    wrong = nil
    do { goals = try await model.goals(for: thing) } catch { wrong = model.words(error) }
  }
}
