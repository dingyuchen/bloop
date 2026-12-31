#if canImport(FoundationModels)
import FoundationModels


@available(iOS 26.0, *)
@Generable
enum LengthUnit {
  case meters, feet
}

@available(iOS 26.0, *)
@Generable
enum TemperatureUnit {
  case celsius, fahrenheit
}

@available(iOS 26.0, *)
@Generable
enum PressureUnit {
  case bar, psi
}

@available(iOS 26.0, *)
@Generable
enum WeightUnit {
  case kilograms, pounds
}

@available(iOS 26.0, *)
@Generable
enum DiveType {
  case shore, boat, wreck, reef, drift, night, deep, cave, training, other
}

@available(iOS 26.0, *)
@Generable
struct Length {
  var value: Double
  @Guide(description: "Unit stated or implied by the diver. 'ft' or 'feet' means feet, 'm' means meters.")
  var unit: LengthUnit
}

@available(iOS 26.0, *)
@Generable
struct Temperature {
  var value: Double
  var unit: TemperatureUnit
}

@available(iOS 26.0, *)
@Generable
struct Pressure {
  var value: Double
  var unit: PressureUnit
}

@available(iOS 26.0, *)
@Generable
struct Weight {
  var value: Double
  var unit: WeightUnit
}

@available(iOS 26.0, *)
@Generable(description: "Only facts from the NEW phrase of a scuba dive transcript.")
struct DiveLog {
  @Guide(description: "Dive date as YYYY-MM-DD. Resolve relative dates like 'yesterday' using today's date.")
  var date: String?

  @Guide(description: "Name of the dive site, e.g. 'Blue Corner'.")
  var siteName: String?

  @Guide(description: "Broader location: island, region, or country.")
  var location: String?

  var diveTypes: [DiveType]

  @Guide(description: "Maximum depth reached.")
  var maxDepth: Length?

  @Guide(description: "Average depth, only if stated.")
  var averageDepth: Length?

  @Guide(description: "Total dive time / bottom time in minutes.")
  var durationMinutes: Int?

  @Guide(description: "Local time the dive started, as HH:mm in 24-hour time.")
  var startTime: String?

  var waterTemperature: Temperature?

  var visibility: Length?

  @Guide(description: "Tank pressure at the start of the dive.")
  var startPressure: Pressure?

  @Guide(description: "Tank pressure at the end of the dive.")
  var endPressure: Pressure?

  @Guide(description: "Breathing gas oxygen percentage. Air is 21; 'EAN32' or 'nitrox 32' is 32.")
  var oxygenPercent: Int?

  var weight: Weight?

  @Guide(description: "Exposure protection, e.g. '5mm wetsuit', 'drysuit', 'rash guard'.")
  var exposureSuit: String?

  @Guide(description: "Names of dive buddies or guides.")
  var buddies: [String]

  @Guide(description: "Marine life sighted, one species or animal per entry.")
  var marineLife: [String]

  @Guide(description: "A short one- or two-sentence summary of anything else notable (conditions, currents, equipment issues).")
  var notes: String?
}
#endif
