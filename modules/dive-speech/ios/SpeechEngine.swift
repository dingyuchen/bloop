@preconcurrency import AVFoundation
import Accelerate
#if canImport(Speech)
import Speech
#endif

struct SpeechFailure: LocalizedError {
  let code: String
  let errorDescription: String?
  init(_ code: String, _ message: String) {
    self.code = code
    errorDescription = message
  }
}

@MainActor
final class SpeechEngine {
  nonisolated init() {}

  typealias Emit = @MainActor @Sendable (String, [String: Any]) -> Void
  private var current: AnyObject?
  private var stopping: Task<Void, Error>?

  static func permission() async -> String {
    if #available(iOS 17, *) {
      return await AVAudioApplication.requestRecordPermission() ? "granted" : "denied"
    }
    return await withCheckedContinuation { continuation in
      AVAudioSession.sharedInstance().requestRecordPermission {
        continuation.resume(returning: $0 ? "granted" : "denied")
      }
    }
  }

  static func availability() async -> String {
    #if canImport(Speech)
    if #available(iOS 26, *) {
      guard SpeechTranscriber.isAvailable else { return "unavailable" }
      guard let locale = await SpeechTranscriber.supportedLocale(equivalentTo: .current)
      else { return "unsupportedLocale" }
      switch await AssetInventory.status(forModules: [Recording.transcriber(locale)]) {
      case .installed: return "available"
      case .unsupported: return "unsupportedLocale"
      case .supported, .downloading: return "needsDownload"
      @unknown default: return "unavailable"
      }
    }
    #endif
    return "unsupportedOS"
  }

  private var preparing: Task<Void, Error>?

  /// Downloads Apple's speech files ahead of time, so dictation works later without a signal.
  func prepare() async throws {
    guard current == nil else { return }
    let task = preparing ?? Task { try await Self.download() }
    preparing = task
    defer { if preparing == task { preparing = nil } }
    try await task.value
  }

  private static func download() async throws {
    #if canImport(Speech)
    if #available(iOS 26, *), SpeechTranscriber.isAvailable,
       let locale = await SpeechTranscriber.supportedLocale(equivalentTo: .current),
       let request = try await AssetInventory.assetInstallationRequest(supporting: [Recording.transcriber(locale)]) {
      try await request.downloadAndInstall()
    }
    #endif
  }

  func start(_ locale: String?, context: [String], emit: @escaping Emit) async throws {
    guard current == nil else { throw SpeechFailure("busy", "Recording already in progress.") }
    #if canImport(Speech)
    if #available(iOS 26, *) {
      let run = Recording(emit: emit)
      current = run
      run.interrupt = { [weak self, weak run] in
        guard let self, let run, self.current === run, !run.cancelled else { return }
        run.interrupted = true
        _ = self.startStop(run)
      }
      run.failure = { [weak self, weak run] error in
        guard let self, let run, self.current === run else { return }
        self.report(error, emit)
        Task { if self.current === run { await self.cancel() } }
      }
      let setup = Task { try await run.begin(locale.map(Locale.init(identifier:)) ?? .current, context) }
      run.setup = setup
      do {
        try await setup.value
      } catch {
        if current === run && !run.cancelled {
          report(error, emit)
          await cancel()
        }
        throw error
      }
      return
    }
    #endif
    throw SpeechFailure("unsupportedOS", "Speech transcription requires iOS 26.")
  }

  private func report(_ error: Error, _ emit: Emit) {
    emit("error", ["code": (error as? SpeechFailure)?.code ?? "speech",
                   "message": error.localizedDescription])
  }

  func stop() async throws {
    #if canImport(Speech)
    if #available(iOS 26, *), let run = current as? Recording {
      if let stopping { return try await stopping.value }
      guard run.listening else { return await cancel() }
      try await startStop(run).value
    }
    #endif
  }

  #if canImport(Speech)
  @available(iOS 26, *)
  private func startStop(_ run: Recording) -> Task<Void, Error> {
    if let stopping { return stopping }
    run.emit("state", ["state": "stopping"])
    run.closeAudio()
    let task = Task<Void, Error> {
      do {
        // The worker always closes the analyzer input, even on conversion failure.
        if run.interrupted {
          _ = await run.worker?.result
        } else {
          try await run.worker?.value
        }
        try await run.analyzer?.finalizeAndFinishThroughEndOfInput()
        try await run.reader?.value
      } catch {
        guard self.current === run, !run.cancelled else { throw error }
        if !run.interrupted {
          self.report(error, run.emit)
          await self.cancel()
          throw error
        }
        // If the analyzer failed during interruption, drain any remaining results.
        await run.analyzer?.cancelAndFinishNow()
        _ = await run.reader?.result
      }
      guard self.current === run, !run.cancelled else { return }
      run.phrases.finish(run.emit)
      if run.interrupted {
        self.report(SpeechFailure("interrupted", "Microphone input changed or was interrupted."), run.emit)
      }
      self.finish(run)
    }
    stopping = task
    return task
  }
  #endif

  func cancel() async {
    #if canImport(Speech)
    if #available(iOS 26, *), let run = current as? Recording {
      run.cancelled = true
      run.setup?.cancel()
      run.worker?.cancel()
      run.reader?.cancel()
      run.closeAudio()
      await run.analyzer?.cancelAndFinishNow()
      finish(run)
    }
    #endif
  }

  #if canImport(Speech)
  @available(iOS 26, *)
  private func finish(_ run: Recording) {
    guard current === run else { return }
    stopping = nil
    current = nil
    run.emit("state", ["state": "idle"])
  }
  #endif
}

#if canImport(Speech)
@available(iOS 26, *)
@MainActor private final class Recording {
  let emit: SpeechEngine.Emit
  var interrupt: (() -> Void)?
  var interrupted = false
  var phrases = Phrases()
  private var observation: NSKeyValueObservation?
  var failure: ((Error) -> Void)?
  var setup: Task<Void, Error>?
  var reader: Task<Void, Error>?
  var worker: Task<Void, Error>?
  var analyzer: SpeechAnalyzer?
  var cancelled = false
  var listening = false
  private let engine = AVAudioEngine()
  private var active = false
  private var observers: [NSObjectProtocol] = []
  private let audio = AsyncStream<BufferCopy>.makeStream(bufferingPolicy: .bufferingNewest(64))

  init(emit: @escaping SpeechEngine.Emit) { self.emit = emit }

  static func transcriber(_ locale: Locale) -> SpeechTranscriber {
    SpeechTranscriber(locale: locale, transcriptionOptions: [],
                      reportingOptions: [.volatileResults, .fastResults],
                      attributeOptions: [.audioTimeRange])
  }

  func begin(_ requested: Locale, _ context: [String]) async throws {
    emit("state", ["state": "preparing"])
    guard SpeechTranscriber.isAvailable else {
      throw SpeechFailure("unavailable", "On-device transcription is unavailable.")
    }
    guard let locale = await SpeechTranscriber.supportedLocale(equivalentTo: requested) else {
      throw SpeechFailure("unsupportedLocale", "This language is unsupported.")
    }
    try Task.checkCancellation()
    guard await SpeechEngine.permission() == "granted" else {
      throw SpeechFailure("denied", "Allow microphone access in Settings.")
    }
    try Task.checkCancellation()
    let module = Self.transcriber(locale)
    if let request = try await AssetInventory.assetInstallationRequest(supporting: [module]) {
      try Task.checkCancellation()
      let progress = request.progress
      observation = Self.observeProgress(progress, recording: self)
      defer { stopObserving() }
      downloadProgress(progress.fractionCompleted)
      try await request.downloadAndInstall()
      try Task.checkCancellation()
      downloadProgress(1)
    }
    try Task.checkCancellation()
    guard let format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [module])
    else { throw SpeechFailure("format", "No compatible transcription format.") }
    try Task.checkCancellation()
    let analyzer = SpeechAnalyzer(modules: [module])
    self.analyzer = analyzer
    if !context.isEmpty {
      let hints = AnalysisContext()
      hints.contextualStrings[.general] = context
      try await analyzer.setContext(hints)
    }
    try Task.checkCancellation()
    let input = AsyncStream<AnalyzerInput>.makeStream()
    reader = Task { [weak self] in
      do {
        for try await result in module.results {
          guard let self, !self.cancelled else { break }
          self.phrases.consume(result, self.emit)
        }
      } catch {
        if let self, self.listening { self.failure?(error) }
        throw error
      }
    }
    try await analyzer.start(inputSequence: input.stream)
    try Task.checkCancellation()
    let session = AVAudioSession.sharedInstance()
    try session.setCategory(.record, mode: .measurement)
    try session.setActive(true)
    active = true
    let node = engine.inputNode
    let ports = session.currentRoute.inputs.map(\.uid)
    let source = node.outputFormat(forBus: 0)
    guard source.channelCount > 0, source.sampleRate > 0,
          let converter = AVAudioConverter(from: source, to: format) else {
      throw SpeechFailure("input", "No usable microphone input.")
    }
    let audio = self.audio
    worker = Task.detached(priority: .userInitiated) { [weak self] in
      defer { input.continuation.finish() }
      var level: Float = 0
      var elapsed = 0.0
      do {
        for await copy in audio.stream {
          let buffer = copy.buffer
          try Task.checkCancellation()
          if let samples = buffer.floatChannelData {
            var rms: Float = 0
            vDSP_rmsqv(samples[0], 1, &rms, vDSP_Length(buffer.frameLength))
            level = 0.65 * level + 0.35 * min(1, sqrt(rms * 6))
            elapsed += Double(buffer.frameLength) / source.sampleRate
            if elapsed >= 0.05 {
              elapsed.formTruncatingRemainder(dividingBy: 0.05)
              await self?.meter(level)
            }
          }
          let output = try convert(buffer, converter)
          if output.frameLength > 0 { input.continuation.yield(AnalyzerInput(buffer: output)) }
        }
      } catch {
        await self?.audioError(error)
        throw error
      }
    }
    node.installTap(onBus: 0, bufferSize: 1024, format: source,
                    block: makeTap(audio.continuation))
    listening = true
    try engine.start()
    for name in [AVAudioSession.interruptionNotification, AVAudioSession.routeChangeNotification] {
      observers.append(NotificationCenter.default.addObserver(forName: name, object: session, queue: .main) {
        [weak self] notification in
        let reason = notification.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt
        let interruption = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
        MainActor.assumeIsolated {
          guard let self, self.listening else { return }
          if name == AVAudioSession.interruptionNotification {
            guard interruption == AVAudioSession.InterruptionType.began.rawValue else { return }
          } else {
            guard let reason, let change = AVAudioSession.RouteChangeReason(rawValue: reason),
                  [.newDeviceAvailable, .oldDeviceUnavailable, .noSuitableRouteForCategory].contains(change),
                  session.currentRoute.inputs.map(\.uid) != ports ||
                    self.engine.inputNode.outputFormat(forBus: 0) != source else { return }
          }
          self.interrupt?()
        }
      })
    }
    emit("state", ["state": "listening"])
  }

  private func audioError(_ error: Error) {
    if listening { failure?(error) }
  }

  private func meter(_ level: Float) {
    if listening { emit("level", ["level": level]) }
  }

  // KVO calls back on the thread updating Progress.
  nonisolated private static func observeProgress(
    _ progress: Progress, recording: Recording
  ) -> NSKeyValueObservation {
    progress.observe(\.fractionCompleted, options: [.new]) { [weak recording] _, _ in
      Task { @MainActor in
        guard let recording, recording.observation != nil else { return }
        recording.downloadProgress(progress.fractionCompleted)
      }
    }
  }

  private func downloadProgress(_ fraction: Double) {
    emit("state", ["state": "downloading", "progress": min(1, max(0, fraction))])
  }

  private func stopObserving() {
    observation?.invalidate()
    observation = nil
  }

  func closeAudio() {
    stopObserving()
    observers.forEach(NotificationCenter.default.removeObserver)
    observers.removeAll()
    if listening {
      listening = false
      engine.inputNode.removeTap(onBus: 0)
      engine.stop()
    }
    audio.continuation.finish()
    if active {
      active = false
      try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
  }
}

// Only the worker reads this private copy after the tap hands it off.
private struct BufferCopy: @unchecked Sendable { let buffer: AVAudioPCMBuffer }

// Keep the realtime callback outside MainActor isolation.
private func makeTap(_ sink: AsyncStream<BufferCopy>.Continuation) -> AVAudioNodeTapBlock {
  { buffer, _ in
    if let copy = buffer.copy() as? AVAudioPCMBuffer { sink.yield(BufferCopy(buffer: copy)) }
  }
}

private func convert(_ buffer: AVAudioPCMBuffer, _ converter: AVAudioConverter) throws -> AVAudioPCMBuffer {
  let format = converter.outputFormat
  let count = ceil(Double(buffer.frameLength) * format.sampleRate / buffer.format.sampleRate)
  guard let output = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: UInt32(count) + 32)
  else { throw SpeechFailure("conversion", "Cannot allocate audio buffer.") }
  var error: NSError?
  nonisolated(unsafe) var supplied = false
  let status = converter.convert(to: output, error: &error) { _, state in
    if supplied { state.pointee = .noDataNow; return nil }
    supplied = true
    state.pointee = .haveData
    return buffer
  }
  if let error { throw error }
  if status == .error { throw SpeechFailure("conversion", "Audio conversion failed.") }
  return output
}

@available(iOS 26, *)
@MainActor private struct Phrases {
  var id = UUID().uuidString
  var pending = AttributedString()

  mutating func consume(_ result: SpeechTranscriber.Result, _ emit: SpeechEngine.Emit) {
    let text = String(result.text.characters).trimmingCharacters(in: .whitespacesAndNewlines)
    if text.isEmpty {
      guard result.isFinal, !pending.characters.isEmpty else { return }
      send("", true, emit)
      pending = AttributedString()
      id = UUID().uuidString
      return
    }
    send(text, result.isFinal, emit)
    if !result.isFinal {
      pending = result.text
      return
    }
    id = UUID().uuidString
    if let index = pending.runs.first(where: {
      guard let time = $0.audioTimeRange else { return false }
      return time.start >= result.range.end
    })?.range.lowerBound {
      pending = AttributedString(pending[index...])
      let rest = String(pending.characters).trimmingCharacters(in: .whitespacesAndNewlines)
      if !rest.isEmpty { send(rest, false, emit) }
      else { pending = AttributedString() }
    } else {
      pending = AttributedString()
    }
  }

  func finish(_ emit: SpeechEngine.Emit) {
    let text = String(pending.characters).trimmingCharacters(in: .whitespacesAndNewlines)
    if !text.isEmpty { send(text, true, emit) }
  }

  func send(_ text: String, _ final: Bool, _ emit: SpeechEngine.Emit) {
    let words = text.split(whereSeparator: \.isWhitespace).enumerated().map {
      ["id": "\(id):\($0.offset)", "text": String($0.element)]
    }
    emit("transcript", ["id": id, "text": text, "words": words, "isFinal": final])
  }
}
#endif
