import ExpoModulesCore
#if canImport(FoundationModels)
import FoundationModels
#endif

public class DiveLogExtractorModule: Module {
  public func definition() -> ModuleDefinition {
    Name("DiveLogExtractor")

    // One of: available, deviceNotEligible, appleIntelligenceNotEnabled, modelNotReady, unsupportedOS
    Function("getAvailability") { () -> String in
      #if canImport(FoundationModels)
      if #available(iOS 26.0, *) {
        switch SystemLanguageModel.default.availability {
        case .available:
          return "available"
        case .unavailable(.deviceNotEligible):
          return "deviceNotEligible"
        case .unavailable(.appleIntelligenceNotEnabled):
          return "appleIntelligenceNotEnabled"
        case .unavailable(.modelNotReady):
          return "modelNotReady"
        case .unavailable:
          return "unknown"
        }
      }
      #endif
      return "unsupportedOS"
    }

    AsyncFunction("prewarm") { () -> Void in
      #if canImport(FoundationModels)
      if #available(iOS 26.0, *), case .available = SystemLanguageModel.default.availability {
        makeSession().prewarm()
      }
      #endif
    }

    AsyncFunction("extractAsync") { (text: String, today: String, previous: String, fields: String) async throws -> [String: Any] in
      #if canImport(FoundationModels)
      if #available(iOS 26.0, *) {
        do {
          return try await extract(text, today, previous, fields)
        } catch ExtractionFailure.guardrail {
          throw ExtractionGuardrailException()
        } catch ExtractionFailure.context {
          throw ExtractionContextException()
        }
      }
      #endif
      throw FoundationModelsUnavailableException()
    }
  }
}

internal final class FoundationModelsUnavailableException: Exception {
  override var reason: String {
    "Apple Foundation Models require iOS 26 or later on an Apple Intelligence–capable device"
  }
}

internal final class ExtractionGuardrailException: Exception {
  override var reason: String { "The model declined this phrase." }
}

internal final class ExtractionContextException: Exception {
  override var reason: String { "Phrase exceeds the model context window." }
}
