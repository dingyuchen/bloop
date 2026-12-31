import ExpoModulesCore

public final class DiveSpeechModule: Module, @unchecked Sendable {
  private let engine = SpeechEngine()

  public func definition() -> ModuleDefinition {
    Name("DiveSpeech")
    Events("transcript", "level", "state", "error")

    AsyncFunction("getSpeechAvailability") { () async -> String in
      await SpeechEngine.availability()
    }

    AsyncFunction("prepareSpeech") { [engine] () async throws in
      try await engine.prepare()
    }

    AsyncFunction("requestSpeechPermission") { () async -> String in
      await SpeechEngine.permission()
    }

    AsyncFunction("startSpeech") { [weak self, engine] (locale: String?, context: [String]) async throws in
      try await engine.start(locale, context: context) { [weak self] event, body in
        self?.sendEvent(event, body)
      }
    }

    AsyncFunction("stopSpeech") { [engine] () async throws in
      try await engine.stop()
    }

    AsyncFunction("cancelSpeech") { [engine] () async in
      await engine.cancel()
    }

    OnDestroy { [engine] in
      Task { await engine.cancel() }
    }
  }
}
