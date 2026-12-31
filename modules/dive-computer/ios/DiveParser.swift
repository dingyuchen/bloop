import Foundation
import LibDCSwift

typealias JSONMap = [String: Any]

extension Data {
  init?(hex: String) {
    guard !hex.isEmpty, hex.utf8.count.isMultiple(of: 2), hex.allSatisfy({ $0.isASCII && $0.isHexDigit }) else { return nil }
    self.init()
    var rest = hex[...]
    while !rest.isEmpty {
      guard let byte = UInt8(rest.prefix(2), radix: 16) else { return nil }
      append(byte)
      rest = rest.dropFirst(2)
    }
  }
}

private func rounded(_ value: Double, _ scale: Double = 100) -> Double? {
  let n = (value * scale).rounded()
  return abs(n) < 1e15 ? n / scale : nil
}

private func position(_ point: dc_location_t) -> JSONMap? {
  guard abs(point.latitude) <= 90, abs(point.longitude) <= 180,
        let lat = rounded(point.latitude, 1e7), let lon = rounded(point.longitude, 1e7) else { return nil }
  return ["latitude": lat, "longitude": lon]
}

private extension Dictionary where Key == String, Value == Any {
  mutating func extend(_ values: JSONMap) {
    if !values.isEmpty { self["extensions"] = ["bloop": values] }
  }
}

enum DiveParser {
  enum Failure: Error { case invalid, empty, nonDive }

  static func parse(_ data: Data, source: JSONMap, device: JSONMap = [:]) throws -> JSONMap {
    guard !data.isEmpty, let vendor = source["vendor"] as? String,
          let product = source["product"] as? String, let model = source["model"] as? NSNumber else { throw Failure.invalid }
    var iterator: OpaquePointer?
    guard dc_descriptor_iterator_new(&iterator, nil) == DC_STATUS_SUCCESS else { throw Failure.invalid }
    defer { dc_iterator_free(iterator) }
    var descriptors: [OpaquePointer] = []
    defer { descriptors.forEach { dc_descriptor_free($0) } }
    var next: OpaquePointer?
    while dc_iterator_next(iterator, &next) == DC_STATUS_SUCCESS, let d = next {
      if String(cString: dc_descriptor_get_vendor(d)) == vendor && String(cString: dc_descriptor_get_product(d)) == product {
        descriptors.append(d)
      } else {
        dc_descriptor_free(d)
      }
    }
    let matches = descriptors.count == 1 ? descriptors : descriptors.filter {
      Double(dc_descriptor_get_model($0)) == model.doubleValue
    }
    guard matches.count == 1, let descriptor = matches.first else { throw Failure.invalid }
    let nautic = dc_descriptor_get_type(descriptor) == DC_FAMILY_SUUNTO_NAUTIC
    // Older Nautic downloads concatenate /Data and /Summary. The linked
    // parser expects the summary first, prefixed by its little-endian size.
    var buffer = data
    let header = Data("SBEM0103".utf8)
    if nautic && data.starts(with: header) {
      guard let split = data.range(of: header, options: .backwards), split.lowerBound > 0,
            var size = UInt32(exactly: data.count - split.lowerBound)?.littleEndian else { throw Failure.invalid }
      buffer = withUnsafeBytes(of: &size) { Data($0) }
      buffer.append(data[split.lowerBound...])
      buffer.append(data[..<split.lowerBound])
    }
    return try buffer.withUnsafeBytes { bytes in
      var pointer: OpaquePointer?
      guard dc_parser_new2(&pointer, nil, descriptor, bytes.bindMemory(to: UInt8.self).baseAddress, bytes.count) == DC_STATUS_SUCCESS,
            let parser = pointer else { throw Failure.invalid }
      defer { dc_parser_destroy(parser) }
      if let clock = source["clock"] as? [String: NSNumber], let dev = clock["devtime"], let sys = clock["systime"] {
        let status = dc_parser_set_clock(parser, dev.uint32Value, sys.int64Value)
        guard status == DC_STATUS_SUCCESS || status == DC_STATUS_UNSUPPORTED else { throw Failure.invalid }
      }
      var info: JSONMap = ["brand": vendor, "model": product]
      info["serial"] = device["serial"]
      info["firmware"] = device["firmware"]
      let samples = Samples(nautic: nautic)
      let status = dc_parser_samples_foreach(parser, { type, value, context in
        guard let value, let context else { return }
        Unmanaged<Samples>.fromOpaque(context).takeUnretainedValue().add(type, value.pointee)
      }, Unmanaged.passUnretained(samples).toOpaque())
      if nautic && status == DC_STATUS_UNSUPPORTED { throw Failure.nonDive }
      guard status == DC_STATUS_SUCCESS else { throw Failure.invalid }
      samples.flush()
      let fields = Fields(parser: parser)
      let seconds = fields.get(DC_FIELD_DIVETIME, UInt32())
      guard samples.seen || (seconds ?? 0) > 0 else { throw nautic ? Failure.empty : Failure.invalid }
      var dive: JSONMap = ["started_at": try start(parser, nautic, source["fingerprint"] as? String)]
      if let seconds, seconds > 0 { dive["submerged_time"] = seconds }
      let maximum = fields.depth(DC_FIELD_MAXDEPTH) ?? samples.maximum
      dive["max_depth"] = maximum
      if let avg = fields.depth(DC_FIELD_AVGDEPTH), avg <= (maximum ?? .infinity) { dive["avg_depth"] = avg }
      else if let avg = samples.average { dive["avg_depth"] = min(avg, maximum ?? avg) }
      let location = fields.get(DC_FIELD_LOCATION, dc_location_t())
      dive["entry_position"] = location.flatMap(position)
      var recording = fields.settings(location, samples)
      recording["device"] = info
      var cylinders = try fields.cylinders()
      if samples.seen { recording["profile"] = samples.profile(&cylinders) }
      if !cylinders.items.isEmpty { dive["cylinders"] = cylinders.items }
      dive["recordings"] = [recording]
      return dive
    }
  }

  private static func start(_ parser: OpaquePointer, _ nautic: Bool, _ fingerprint: String?) throws -> String {
    var dt = dc_datetime_t()
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.calendar = Calendar(identifier: .gregorian)
    formatter.timeZone = .gmt
    formatter.dateFormat = "yyyy-MM-dd'T'HH:mm:ss"
    if dc_parser_get_datetime(parser, &dt) == DC_STATUS_SUCCESS {
      let wall = String(format: "%04d-%02d-%02dT%02d:%02d:%02d", dt.year, dt.month, dt.day, dt.hour, dt.minute, dt.second)
      if let date = formatter.date(from: wall), formatter.string(from: date) == wall {
        if dt.timezone == Int32.min { return wall }
        let minutes = Int(dt.timezone) / 60
        guard abs(minutes) < 1440 else { throw Failure.invalid }
        return wall + String(format: "%@%02d:%02d", minutes < 0 ? "-" : "+", abs(minutes) / 60, abs(minutes) % 60)
      }
    }
    guard nautic, let fingerprint, let bytes = Data(hex: fingerprint), bytes.count == 4 else { throw Failure.invalid }
    let seconds = bytes.reversed().reduce(UInt32(0)) { ($0 << 8) | UInt32($1) }
    let instant = Date(timeIntervalSince1970: Double(seconds))
    formatter.timeZone = .current
    formatter.dateFormat += "xxxxx"
    return formatter.string(from: instant)
  }
}

private struct Fields {
  let parser: OpaquePointer

  func get<T>(_ field: dc_field_type_t, _ initial: T, _ index: UInt32 = 0) -> T? {
    var value = initial
    return withUnsafeMutablePointer(to: &value, { dc_parser_get_field(parser, field, index, $0) }) == DC_STATUS_SUCCESS ? value : nil
  }

  func depth(_ field: dc_field_type_t) -> Double? {
    guard let n = get(field, 0.0), let d = rounded(n), d > 0 else { return nil }
    return d
  }

  func settings(_ location: dc_location_t?, _ samples: Samples) -> JSONMap {
    var result = JSONMap(), extra = JSONMap()
    if let mode = get(DC_FIELD_DIVEMODE, DC_DIVEMODE_OC) {
      let names = ["freedive", "gauge", "open_circuit", "closed_circuit", "semi_closed"]
      if mode.rawValue < names.count { result["mode"] = names[Int(mode.rawValue)] }
    }
    if let model = get(DC_FIELD_DECOMODEL, dc_decomodel_t()), model.type != DC_DECOMODEL_NONE {
      var deco: JSONMap = ["conservatism": model.conservatism]
      switch model.type {
      case DC_DECOMODEL_BUHLMANN:
        deco["algorithm"] = "buhlmann"
        let gf = model.params.gf
        if gf.high > 0 && gf.high <= 100 && gf.low <= gf.high {
          deco["gf_low"] = gf.low
          deco["gf_high"] = gf.high
        }
      case DC_DECOMODEL_RGBM: deco["algorithm"] = "rgbm"
      case DC_DECOMODEL_VPM: deco["name"] = "VPM"
      case DC_DECOMODEL_DCIEM: deco["name"] = "DCIEM"
      default: break
      }
      result["deco_model"] = deco
    }
    if let water = get(DC_FIELD_SALINITY, dc_salinity_t()) {
      if water.density.isFinite { extra["density"] = water.density }
      if water.type == DC_WATER_FRESH { result["salinity"] = "fresh" }
      if water.type == DC_WATER_SALT { result["salinity"] = abs(water.density - 1020) < 0.5 ? "en13319" : "salt" }
    }
    if let pressure = get(DC_FIELD_ATMOSPHERIC, 0.0), let p = rounded(pressure, 10000) {
      if (0.4...1.2).contains(p) { result["surface_pressure"] = p }
      else { extra["atmospheric"] = pressure }
    }
    if let altitude = location?.altitude, altitude.isFinite { extra["altitude"] = altitude }
    for (key, field) in [("temperature_surface", DC_FIELD_TEMPERATURE_SURFACE),
                         ("temperature_minimum", DC_FIELD_TEMPERATURE_MINIMUM),
                         ("temperature_maximum", DC_FIELD_TEMPERATURE_MAXIMUM), ("ppo2_max", DC_FIELD_PPO2_MAX)] {
      if let value = get(field, 0.0), value.isFinite { extra[key] = value }
    }
    if extra["temperature_minimum"] == nil { extra["temperature_minimum"] = samples.minimumTemperature }
    result.extend(extra)
    return result
  }

  func cylinders() throws -> Cylinders {
    let mixes = get(DC_FIELD_GASMIX_COUNT, UInt32()) ?? 0
    let tanks = get(DC_FIELD_TANK_COUNT, UInt32()) ?? 0
    guard mixes <= 1024, tanks <= 1024 else { throw DiveParser.Failure.invalid }
    var result = Cylinders()
    var gases = [UInt32: dc_gasmix_t]()
    for i in 0..<mixes { gases[i] = get(DC_FIELD_GASMIX, dc_gasmix_t(), i) }
    for i in 0..<tanks {
      guard let tank = get(DC_FIELD_TANK, dc_tank_t(), i) else { continue }
      result.tanks[i] = result.items.count
      result.append(tank, tank.gasmix, gases[tank.gasmix])
    }
    for i in 0..<mixes where result.mixes[i] == nil && gases[i] != nil { result.append(nil, i, gases[i]) }
    return result
  }
}

private struct Cylinders {
  var items = [JSONMap]()
  var tanks = [UInt32: Int]()
  var mixes = [UInt32: Int]()

  mutating func append(_ tank: dc_tank_t?, _ index: UInt32, _ gas: dc_gasmix_t?) {
    var item = JSONMap(), extra = JSONMap()
    if let gas {
      if mixes[index] == nil { mixes[index] = items.count }
      if let o = rounded(gas.oxygen * 100, 10), (0...100).contains(o) {
        item["oxygen"] = o
        if let h = rounded(gas.helium * 100, 10), h >= 0 { item["helium"] = min(h, (1000 - o * 10).rounded() / 10) }
      }
    }
    if let tank {
      if tank.type == DC_TANKVOLUME_METRIC || tank.type == DC_TANKVOLUME_IMPERIAL {
        extra["volume_type"] = tank.type == DC_TANKVOLUME_METRIC ? "metric" : "imperial"
        if let volume = rounded(tank.volume), volume > 0 { item["volume"] = volume }
      }
      if tank.workpressure.isFinite && tank.workpressure > 0 { extra["working_pressure"] = tank.workpressure }
      if tank.beginpressure <= 350, let p = rounded(tank.beginpressure), p > 0 { item["start_pressure"] = p }
      if tank.endpressure > 0, tank.endpressure <= 350, let p = rounded(tank.endpressure), p <= (item["start_pressure"] as? Double ?? 350) { item["end_pressure"] = p }
    }
    for usage in [gas?.usage, tank?.usage] {
      if usage == DC_USAGE_OXYGEN { item["role"] = "oxygen" }
      if usage == DC_USAGE_DILUENT { item["role"] = "diluent" }
      if usage == DC_USAGE_SIDEMOUNT { item["usage"] = "parallel" }
    }
    item.extend(extra)
    items.append(item)
  }
}

private struct Series {
  var times = [Int]()
  var values = [Int]()
  var json: JSONMap { ["times": times, "values": values] }

  mutating func add(_ time: Int, _ value: Int) {
    guard time > (times.last ?? -1) else { return }
    times.append(time)
    values.append(value)
  }
}

private final class Samples {
  private let nautic: Bool
  private var stretches = [ClosedRange<Int>]()
  private var area = 0.0

  var average: Double? {
    let time = stretches.reduce(0) { $0 + $1.upperBound - $1.lowerBound }
    return time > 0 ? rounded(area / Double(time)) : nil
  }

  var minimumTemperature: Double? {
    guard let temperatures = channels["temperature"] else { return nil }
    return underwater(zip(temperatures.times, temperatures.values)).min().map { Double($0) / 100 }
  }

  private func underwater<Value>(_ readings: some Sequence<(Int, Value)>) -> [Value] {
    var rest = stretches[...]
    return readings.compactMap { time, value in
      rest = rest.drop { $0.upperBound < time }
      return rest.first?.contains(time) == true ? value : nil
    }
  }

  init(nautic: Bool) {
    self.nautic = nautic
  }

  var seen = false
  var maximum: Double?
  private var time = 0, duration = 0
  private var channels = [String: Series]()
  private var pressures = [UInt32: [(Int, Double)]]()
  private var sensors = [UInt32: Series]()
  private var events = [JSONMap](), stops = [JSONMap](), track = [JSONMap]()
  private var switches = [Int: UInt32]()
  private var previousStop: [String: AnyHashable]?
  private var pending = [String: Int]()
  private var gas: UInt32?
  private var pendingEvents = [JSONMap]()

  private func scaled(_ value: Double, _ scale: Double = 100) -> Int? {
    let n = (value * scale).rounded()
    return abs(n) < 1e15 ? Int(n) : nil
  }

  func add(_ type: dc_sample_type_t, _ v: dc_sample_value_t) {
    if type == DC_SAMPLE_TIME {
      flush()
      time = Int(Int32(bitPattern: v.time))
    }
    guard time >= 0 else { return }
    seen = true
    duration = max(duration, time)
    switch type {
    case DC_SAMPLE_DEPTH:
      pending["depth"] = scaled(v.depth)
    case DC_SAMPLE_TEMPERATURE: pending["temperature"] = scaled(v.temperature)
    case DC_SAMPLE_HEARTBEAT: pending["heart_rate"] = v.heartbeat > 0 ? Int(v.heartbeat) : nil
    case DC_SAMPLE_RBT: pending["rbt"] = Int(v.rbt)
    case DC_SAMPLE_BEARING: pending["bearing"] = Int(v.bearing)
    case DC_SAMPLE_SETPOINT: pending["setpoint"] = scaled(v.setpoint)
    case DC_SAMPLE_CNS: pending["cns"] = v.cns >= 0 ? scaled(v.cns, 1000) : nil
    case DC_SAMPLE_DECO:
      let d = v.deco
      guard d.type <= DC_DECO_DEEPSTOP.rawValue else { return }
      if d.tts > 0 { pending["tts"] = Int(d.tts) }
      if d.type == DC_DECO_NDL.rawValue {
        pending["ndl"] = Int(d.time)
        previousStop = nil
      } else if let depth = scaled(d.depth) {
        let kind: String
        switch d.type {
        case DC_DECO_DECOSTOP.rawValue:
          kind = "deco"
          pending["ceiling"] = depth
        case DC_DECO_SAFETYSTOP.rawValue: kind = "safety"
        default: kind = "deep"
        }
        let stop: [String: AnyHashable] = ["kind": kind, "depth": depth, "duration": d.time]
        if stop != previousStop {
          stops.append(["time": time, "kind": kind, "depth": depth, "duration": d.time])
          previousStop = stop
        }
      }
    case DC_SAMPLE_GASMIX:
      if v.gasmix != UInt32.max { gas = v.gasmix }
    case DC_SAMPLE_PRESSURE:
      let tank = v.pressure.tank
      if v.pressure.value > 0, v.pressure.value <= 350, time > (pressures[tank]?.last?.0 ?? -1) {
        pressures[tank, default: []].append((time, v.pressure.value))
      }
    case DC_SAMPLE_PPO2:
      if v.ppo2.value >= 0, let n = scaled(v.ppo2.value) {
        if v.ppo2.sensor == UInt32.max { channels["ppo2", default: Series()].add(time, n) }
        else { sensors[v.ppo2.sensor, default: Series()].add(time, n) }
      }
    case DC_SAMPLE_LOCATION:
      if var point = position(v.location) {
        point["time"] = time
        if v.location.altitude.isFinite { point["altitude"] = v.location.altitude }
        track.append(point)
      }
    case DC_SAMPLE_EVENT:
      let e = v.event
      guard e.type != SAMPLE_EVENT_NONE.rawValue else { return }
      var event: JSONMap = ["time": time]
      if let type = Self.types[e.type] { event["type"] = type }
      else { event["label"] = Self.labels[e.type] ?? "event \(e.type)" }
      event.extend(["type": e.type, "flags": e.flags, "value": e.value, "time": e.time])
      pendingEvents.append(event)
    default: break
    }
  }

  private static let types: [UInt32: String] = [
    3: "ascent_rate", 4: "ceiling_violation", 8: "bookmark", 10: "safety_stop", 12: "safety_stop",
    13: "safety_stop_mandatory", 14: "deep_stop", 20: "ppo2_high"
  ]
  private static let labels: [UInt32: String] = [
    1: "deco stop", 2: "remaining bottom time", 5: "workload", 6: "transmitter", 7: "violation",
    9: "surface", 11: "gas change", 15: "ceiling (safety stop)", 16: "floor", 17: "dive time",
    18: "maximum depth", 19: "OLF", 21: "air time", 22: "RGBM", 23: "heading", 24: "tissue level", 25: "gas change"
  ]

  func flush() {
    if let cm = pending["depth"], cm > 100, time > (channels["depth"]?.times.last ?? -1) {
      if let previous = channels["depth"]?.values.last, previous > 100, let stretch = stretches.popLast() {
        area += Double(cm + previous) / 200 * Double(time - stretch.upperBound)
        stretches.append(stretch.lowerBound...time)
      } else {
        stretches.append(time...time)
      }
    }
    for (key, value) in pending { channels[key, default: Series()].add(time, value) }
    pending.removeAll(keepingCapacity: true)
    if let gas {
      switches[events.count] = gas
      events.append(["time": time, "type": "gas_switch"])
      self.gas = nil
    }
    events.append(contentsOf: pendingEvents)
    pendingEvents.removeAll(keepingCapacity: true)
    if let cm = channels["depth"]?.values.last, cm > 0 { maximum = max(maximum ?? 0, Double(cm) / 100) }
  }

  func profile(_ cylinders: inout Cylinders) -> JSONMap {
    var result: JSONMap = ["duration": duration], extra = JSONMap()
    for (key, series) in channels {
      if ["rbt", "bearing", "setpoint"].contains(key) { extra[key] = series.json }
      else { result[key] = series.json }
    }
    var numbered = false
    for (index, mix) in switches {
      if let number = cylinders.mixes[mix] {
        events[index]["gas_number"] = number
        numbered = true
      }
    }
    if !pressures.isEmpty {
      numbered = true
      result["pressures"] = pressures.keys.sorted().compactMap { key -> JSONMap? in
        guard let pressure = pressures[key] else { return nil }
        let index = cylinders.tanks[key] ?? cylinders.items.count
        if cylinders.tanks[key] == nil { cylinders.items.append([:]) }
        var series = Series()
        for (time, value) in pressure { series.add(time, Int((value * 10).rounded())) }
        let readings = underwater(pressure).compactMap { rounded($0) }.filter { $0 > 0 }
        if let first = readings.first, let last = readings.last, last <= first {
          var item = cylinders.items[index]
          // Nautic includes surface purges in its reported end pressure.
          let start = item["start_pressure"] as? Double ?? first
          let end = nautic ? last : item["end_pressure"] as? Double ?? last
          if end <= start {
            item["start_pressure"] = start
            item["end_pressure"] = end
            cylinders.items[index] = item
          }
        }
        return ["times": series.times, "values": series.values, "gas_number": index]
      }
    }
    if numbered {
      for i in cylinders.items.indices { cylinders.items[i]["gas_number"] = i }
    }
    if !events.isEmpty {
      result["events"] = events.sorted { ($0["time"] as? Int ?? 0) < ($1["time"] as? Int ?? 0) }
    }
    if !sensors.isEmpty {
      extra["ppo2_sensors"] = sensors.keys.sorted().compactMap { key -> JSONMap? in
        var series = sensors[key]?.json
        series?["sensor"] = key
        return series
      }
    }
    if !track.isEmpty { extra["track"] = track }
    if !stops.isEmpty { extra["stops"] = stops }
    result.extend(extra)
    return result
  }
}
