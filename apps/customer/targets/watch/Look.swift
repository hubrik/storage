// The colours of the brand and the parts that several screens share.
import SwiftUI

extension Color {
  static let pine = Color(red: 0x01 / 255, green: 0x24 / 255, blue: 0x16 / 255)
  static let card = Color(red: 0x0B / 255, green: 0x35 / 255, blue: 0x25 / 255)
  static let ivory = Color(red: 0xFA / 255, green: 0xED / 255, blue: 0xD2 / 255)
  static let soft = Color(red: 0xAE / 255, green: 0xBC / 255, blue: 0xAE / 255)
  static let cube = Color(red: 0xFF / 255, green: 0x5A / 255, blue: 0x00 / 255)
  static let wrong = Color(red: 0xFF / 255, green: 0xA3 / 255, blue: 0xA8 / 255)
}

/// The orange cube of the logo: `cubeIcon` in packages/ui/src/logo.ts.
struct Cube: View {
  private struct Faces: Shape {
    private static let faces: [[(CGFloat, CGFloat)]] = [
      [(50, 0), (98.33, 26.8), (82.63, 35.54), (50, 17.49), (17.37, 35.54), (1.67, 26.8)],
      [(0, 33.33), (46.39, 59.16), (46.39, 113.87), (0, 88.05)],
      [(53.61, 59.16), (100, 33.33), (100, 88.05), (53.61, 113.87)],
    ]

    func path(in rect: CGRect) -> Path {
      var path = Path()
      for face in Faces.faces {
        path.addLines(face.map {
          CGPoint(x: rect.minX + $0.0 / 100 * rect.width, y: rect.minY + $0.1 / 113.87 * rect.height)
        })
        path.closeSubpath()
      }
      return path
    }
  }

  let width: CGFloat

  var body: some View {
    Faces().fill(Color.cube).frame(width: width, height: width * 1.1387).accessibilityHidden(true)
  }
}

/// A big button that says what it is doing.
struct Act: View {
  let label: String
  let icon: String
  var main = true
  var busy = false
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      HStack(spacing: 8) {
        if busy { ProgressView().frame(width: 20, height: 20) } else { Image(systemName: icon) }
        Text(label).fontWeight(.semibold).multilineTextAlignment(.leading)
        Spacer(minLength: 0)
      }
      .padding(.vertical, 6)
    }
    .buttonStyle(.borderedProminent)
    .buttonBorderShape(.roundedRectangle(radius: 14))
    .tint(main ? .cube : .card)
    .foregroundStyle(main ? Color.pine : Color.ivory)
    .disabled(busy)
  }
}

/// A line in a list: a name, and a smaller line under it.
struct Line: View {
  let name: String
  var detail = ""
  var icon: String?
  var count: Int?

  var body: some View {
    HStack(spacing: 8) {
      if let icon { Image(systemName: icon).foregroundStyle(Color.cube).frame(width: 22) }
      VStack(alignment: .leading, spacing: 1) {
        Text(name).foregroundStyle(Color.ivory).lineLimit(2)
        if !detail.isEmpty { Text(detail).font(.footnote).foregroundStyle(Color.soft).lineLimit(2) }
      }
      if let count {
        Spacer(minLength: 0)
        Text("\(count)").font(.footnote).foregroundStyle(Color.soft)
          .accessibilityLabel(count == 1 ? "1 thing" : "\(count) things")
      }
    }
  }
}

struct Wrong: View {
  let text: String

  var body: some View {
    Text(text).font(.footnote).foregroundStyle(Color.wrong)
  }
}

extension View {
  /// Pine behind every screen.
  func onPine() -> some View {
    containerBackground(Color.pine.gradient, for: .navigation)
  }
}
