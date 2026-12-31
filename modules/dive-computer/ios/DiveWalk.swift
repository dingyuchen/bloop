import CryptoKit
import Foundation
import LibDCSwift

// Only the walk queue touches the device. Parsing and delivery run in order,
// with bounded back pressure even when the driver buffered the entire log.
final class DiveWalk: @unchecked Sendable {
  private let pointer: UnsafeMutablePointer<device_data_t>
  private let id: String
  private let fingerprints: [String: String]
  private let send: (String, JSONMap) -> Void
  private let parsing = DispatchQueue(label: "bloop.dive.parse", qos: .userInitiated)
  private let slots = DispatchSemaphore(value: 3)
  private var matched = false
  private var incomplete = false
  private var count = 0
  private var newest: String?
  private var empty = false

  init(_ pointer: UnsafeMutablePointer<device_data_t>, _ id: String, _ fingerprints: [String: String],
       send: @escaping (String, JSONMap) -> Void) {
    self.pointer = pointer
    self.id = id
    self.fingerprints = fingerprints
    self.send = send
  }

  private var family: dc_family_t { dc_descriptor_get_type(pointer.pointee.descriptor) }
  private var key: String {
    let data = pointer.pointee
    guard data.have_devinfo != 0, data.devinfo.serial != 0 else { return id }
    let vendor = String(cString: dc_descriptor_get_vendor(data.descriptor))
    let name = DeviceConfiguration.DeviceFamily(dcFamily: family)?.rawValue
      ?? String(cString: dc_descriptor_get_product(data.descriptor))
    return "\(vendor):\(name):" + String(format: "%08x", data.devinfo.serial)
  }

  private var computer: JSONMap {
    let data = pointer.pointee
    var info: JSONMap = [
      "key": key, "vendor": String(cString: dc_descriptor_get_vendor(data.descriptor)),
      "product": String(cString: dc_descriptor_get_product(data.descriptor)),
      "model": dc_descriptor_get_model(data.descriptor)
    ]
    if data.have_devinfo != 0 {
      // A BLE name can open a generic descriptor shared by several models.
      if data.devinfo.model != 0, data.devinfo.model != dc_descriptor_get_model(data.descriptor),
         let detected = DeviceCatalog.all.first(where: {
           $0.dcFamily == family && $0.vendor == info["vendor"] as? String && $0.model == data.devinfo.model
         }) {
        info["product"] = detected.product
        info["model"] = detected.model
      }
      if data.devinfo.serial != 0 { info["serial"] = String(format: "%08x", data.devinfo.serial) }
      if data.devinfo.firmware != 0 { info["firmware"] = String(data.devinfo.firmware) }
    }
    return info
  }

  private var known: Data? { fingerprints[key].flatMap(Data.init(hex:)) }

  private func clearFingerprint() {
    free(pointer.pointee.fingerprint)
    pointer.pointee.fingerprint = nil
    pointer.pointee.fsize = 0
  }

  func run() -> JSONMap {
    guard let device = pointer.pointee.device, pointer.pointee.descriptor != nil else { return ["outcome": "failed"] }
    let context = Unmanaged.passUnretained(self).toOpaque()
    pointer.pointee.fingerprint_context = context
    pointer.pointee.lookup_fingerprint = { context, _, _, size in
      guard let context, let size else { return nil }
      size.pointee = 0
      let walk = Unmanaged<DiveWalk>.fromOpaque(context).takeUnretainedValue()
      walk.clearFingerprint()
      guard let bytes = walk.known, let buffer = malloc(bytes.count)?.assumingMemoryBound(to: UInt8.self) else { return nil }
      bytes.copyBytes(to: buffer, count: bytes.count)
      size.pointee = bytes.count
      return buffer
    }
    defer {
      clearFingerprint()
      pointer.pointee.lookup_fingerprint = nil
      pointer.pointee.fingerprint_context = nil
    }
    if let known, let size = UInt32(exactly: known.count) {
      _ = known.withUnsafeBytes { dc_device_set_fingerprint(device, $0.bindMemory(to: UInt8.self).baseAddress, size) }
    }

    let timer = DispatchSource.makeTimerSource(queue: .global(qos: .userInitiated))
    let stopped = DispatchSemaphore(value: 0)
    timer.schedule(deadline: .now(), repeating: 0.25)
    timer.setEventHandler { self.progress() }
    timer.setCancelHandler { stopped.signal() }
    timer.resume()
    let status = dc_device_foreach(device, { data, size, fingerprint, length, context in
      guard let context else { return 0 }
      let walk = Unmanaged<DiveWalk>.fromOpaque(context).takeUnretainedValue()
      guard let data, fingerprint != nil || length == 0 else {
        walk.incomplete = true
        return 0
      }
      let fp = fingerprint.flatMap { length > 0 ? Data(bytes: $0, count: Int(length)) : nil }
      if let fp, fp == walk.known {
        walk.matched = true
        return 0
      }
      walk.enqueue(Data(bytes: data, count: Int(size)), fp)
      return 1
    }, context)
    timer.cancel()
    stopped.wait()
    parsing.sync {}
    let nautic = family == DC_FAMILY_SUUNTO_NAUTIC
    let outcome: String
    if status == DC_STATUS_CANCELLED { outcome = "cancelled" }
    else if nautic && suunto_nautic_device_taken_over(device) != 0 { outcome = "busy" }
    else if incomplete { outcome = count == 0 ? "failed" : "interrupted" }
    else if empty { outcome = count == 0 ? "busy" : "interrupted" }
    else if status == DC_STATUS_SUCCESS || (status == DC_STATUS_PROTOCOL && matched) {
      outcome = count == 0 ? "noNewDives" : "completed"
    } else if count == 0 && known != nil && status == DC_STATUS_UNSUPPORTED { outcome = "noNewDives" }
    else { outcome = count > 0 ? "interrupted" : "failed" }
    var result: JSONMap = ["outcome": outcome, "computer": computer]
    if outcome == "completed" { result["fingerprint"] = newest }
    return result
  }

  private func progress() {
    let total = pointer.pointee.progress.maximum
    let fraction = pointer.pointee.have_progress != 0 && total > 0
      ? min(1, Double(pointer.pointee.progress.current) / Double(total)) : nil
    parsing.async {
      var event: JSONMap = ["phase": "downloading", "dives": self.count]
      event["fraction"] = fraction
      self.send("progress", event)
    }
  }

  private func enqueue(_ data: Data, _ fingerprint: Data?) {
    slots.wait()
    let info = computer, prefix = key
    let fp = fingerprint.map { $0.map { String(format: "%02x", $0) }.joined() }
    var source = info
    for key in ["key", "serial", "firmware"] { source.removeValue(forKey: key) }
    source["fingerprint"] = fp
    source["libdivecomputer"] = LibDCLogging.libdivecomputerVersion
    if pointer.pointee.have_clock != 0 {
      let clock = pointer.pointee.clock
      source["clock"] = ["devtime": clock.devtime, "systime": clock.systime] as JSONMap
    }
    parsing.async { [source] in
      defer { self.slots.signal() }
      autoreleasepool {
        var event: JSONMap = ["source": source]
        do {
          event["dive"] = try DiveParser.parse(data, source: source, device: info)
        } catch DiveParser.Failure.nonDive {
          return
        } catch DiveParser.Failure.empty {
          self.empty = true
          return
        } catch {
          // Keep unreadable bytes for a later parser.
        }
        let suffix = fp ?? SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
        event["key"] = prefix + ":" + suffix
        event["raw"] = data.base64EncodedString()
        self.send("dive", event)
        if self.count == 0 { self.newest = fp }
        self.count += 1
      }
    }
  }
}
