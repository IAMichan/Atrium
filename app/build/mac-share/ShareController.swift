import Cocoa
import UniformTypeIdentifiers

/// Atrium in the share menu of macOS. It copies what is shared to its own folder and opens it with
/// the Atrium it is part of (src/main/shared.ts), which asks for the chat. It has no window.
/// Compiled and signed by scripts/mac-share.cjs.
@objc(ShareController)
final class ShareController: NSViewController {
  private let lock = NSLock()
  private var files: [Int: URL] = [:]
  private var started = false

  override func loadView() {
    view = NSView(frame: NSRect(x: 0, y: 0, width: 1, height: 1))
  }

  override func viewDidAppear() {
    super.viewDidAppear()
    if started { return }
    started = true
    share()
  }

  private func share() {
    let items = extensionContext?.inputItems as? [NSExtensionItem] ?? []
    let providers = items.flatMap { $0.attachments ?? [] }
    let root = FileManager.default.temporaryDirectory.appendingPathComponent("shared")
    removeOld(root)
    let folder = root.appendingPathComponent(UUID().uuidString)
    let all = DispatchGroup()
    for (index, provider) in providers.enumerated() {
      all.enter()
      load(provider, to: folder.appendingPathComponent(String(index))) { file in
        self.lock.lock()
        self.files[index] = file
        self.lock.unlock()
        all.leave()
      }
    }
    all.notify(queue: .main) { self.open() }
  }

  private func load(
    _ provider: NSItemProvider, to folder: URL, done: @escaping (URL?) -> Void
  ) {
    let name = provider.suggestedName
    let file = UTType.fileURL.identifier
    if provider.hasItemConformingToTypeIdentifier(file) {
      provider.loadItem(forTypeIdentifier: file, options: nil) { item, _ in
        let url = item as? URL ?? (item as? Data).flatMap { URL(dataRepresentation: $0, relativeTo: nil) }
        done(url.flatMap { self.copy($0, to: folder, name: nil) })
      }
      return
    }
    guard let type = provider.registeredTypeIdentifiers.first(where: {
      UTType($0)?.conforms(to: .data) ?? false
    }) else { return done(nil) }
    // The file is only there until this returns.
    provider.loadFileRepresentation(forTypeIdentifier: type) { url, _ in
      done(url.flatMap { self.copy($0, to: folder, name: name) })
    }
  }

  private func copy(_ from: URL, to folder: URL, name: String?) -> URL? {
    var last = (name ?? from.lastPathComponent).replacingOccurrences(of: "/", with: "-")
    if (last as NSString).pathExtension.isEmpty, !from.pathExtension.isEmpty {
      last += "." + from.pathExtension
    }
    let target = folder.appendingPathComponent(last)
    do {
      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      try FileManager.default.copyItem(at: from, to: target)
      return target
    } catch {
      return nil
    }
  }

  private func open() {
    let urls = files.sorted { $0.key < $1.key }.map { $0.value }
    // Atrium.app/Contents/PlugIns/AtriumShare.appex
    let app = Bundle.main.bundleURL
      .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    if urls.isEmpty { return finish(CocoaError(.fileReadUnknown)) }
    NSWorkspace.shared.open(
      urls, withApplicationAt: app, configuration: NSWorkspace.OpenConfiguration()
    ) { _, error in
      DispatchQueue.main.async { self.finish(error) }
    }
  }

  private func finish(_ error: Error?) {
    if let error = error {
      extensionContext?.cancelRequest(withError: error)
    } else {
      extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
    }
  }

  /// Atrium reads the files at once, so those of an hour ago are no longer needed.
  private func removeOld(_ root: URL) {
    let key = URLResourceKey.creationDateKey
    let old = try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: [key])
    for folder in old ?? [] {
      let made = (try? folder.resourceValues(forKeys: [key]))?.creationDate ?? .distantPast
      if made.timeIntervalSinceNow < -3600 { try? FileManager.default.removeItem(at: folder) }
    }
  }
}
