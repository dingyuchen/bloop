import Combine
import CoreBluetooth
import ExpoModulesCore
import LibDCSwift

public final class DiveComputerModule: Module, @unchecked Sendable {
  private var manager: CoreBluetoothManager?
  private var observations = Set<AnyCancellable>()
  private var active: Download?
  private let parsing = DispatchQueue(label: "bloop.dive.reparse", qos: .userInitiated)

  public func definition() -> ModuleDefinition {
    Name("DiveComputer")
    Events("bluetooth", "devices", "progress", "dive")

    AsyncFunction("startScan") { self.startScan() }.runOnQueue(.main)
    AsyncFunction("stopScan") { self.stopScan() }.runOnQueue(.main)
    AsyncFunction("downloadDives") { (id: String, fingerprints: [String: String], promise: Promise) in
      self.download(id, fingerprints, promise)
    }.runOnQueue(.main)
    AsyncFunction("cancelDownload") { () -> Void in
      self.active?.cancel()
    }.runOnQueue(.main)
    AsyncFunction("parseDive") { (raw: String, source: [String: Any]) throws -> [String: Any] in
      guard let bytes = Data(base64Encoded: raw) else { throw DiveParser.Failure.invalid }
      return try DiveParser.parse(bytes, source: source)
    }.runOnQueue(parsing)

    OnDestroy {
      DispatchQueue.main.async {
        self.stopScan()
        if let active = self.active {
          active.cancel()
        } else {
          self.manager?.close(clearDevicePtr: true, completion: {})
        }
      }
    }
  }

  private func startScan() {
    guard active == nil else { return }
    stopScan()
    let manager = CoreBluetoothManager.sharedManager
    self.manager = manager
    manager.discoveredPeripherals = []
    manager.$discoveredPeripherals.sink { [weak self] peripherals in
      let devices = peripherals.compactMap { peripheral -> [String: String]? in
        guard let name = peripheral.name else { return nil }
        let display = DeviceConfiguration.getDeviceDisplayName(from: name)
        return ["id": peripheral.identifier.uuidString, "name": display.isEmpty ? name : display]
      }
      self?.sendEvent("devices", ["devices": devices])
    }.store(in: &observations)

    // @Published fires before isBluetoothReady changes. Scan after the setter returns.
    manager.$isBluetoothReady.sink { [weak self, weak manager] ready in
      guard let manager else { return }
      let state: String
      switch manager.centralManager.state {
      case .poweredOn: state = "on"
      case .poweredOff: state = "off"
      case .unauthorized: state = "unauthorized"
      case .unsupported: state = "unsupported"
      default: state = "unknown"
      }
      self?.sendEvent("bluetooth", ["state": state])
      if ready {
        DispatchQueue.main.async { [weak self] in
          guard let self, !self.observations.isEmpty, manager.isBluetoothReady else { return }
          manager.startScanning(omitUnsupportedPeripherals: true)
        }
      }
    }.store(in: &observations)
  }

  private func stopScan() {
    observations.removeAll()
    guard let manager, manager.isScanning else { return }
    // CoreBluetooth has already stopped the scan if Bluetooth was turned off.
    if manager.isBluetoothReady { manager.stopScanning() } else { manager.isScanning = false }
  }

  private func download(_ id: String, _ fingerprints: [String: String], _ promise: Promise) {
    guard active == nil else {
      promise.reject(Exception(name: "DownloadInProgress", description: "A download is already running."))
      return
    }
    stopScan()
    guard let manager else {
      promise.resolve(["outcome": "connectFailed"] as [String: Any])
      return
    }
    let job = Download(manager: manager, promise: promise)
    active = job
    sendEvent("progress", ["phase": "connecting", "dives": 0])
    guard let peripheral = manager.discoveredPeripherals.first(where: { $0.identifier.uuidString == id }),
          let name = peripheral.name else {
      finish(job, ["outcome": "connectFailed"])
      return
    }
    DeviceConfiguration.setupContext()
    DispatchQueue.global(qos: .userInitiated).async {
      let status = DeviceConfiguration.openBLEDeviceStatus(name: name, deviceAddress: id)
      let busy = status == DC_STATUS_TIMEOUT && DeviceConfiguration.fromName(name)?.family == .suuntoNautic
      DispatchQueue.main.async {
        guard !job.cancelled, status == DC_STATUS_SUCCESS, let pointer = manager.openedDeviceDataPtr else {
          self.finish(job, ["outcome": busy ? "busy" : "connectFailed"])
          return
        }
        manager.currentRetrievalDevice = peripheral
        manager.isRetrievingLogs = true
        job.walking = true
        let walk = DiveWalk(pointer, id, fingerprints) { name, event in
          DispatchQueue.main.sync { self.sendEvent(name, event) }
        }
        manager.withDeviceHeld(pointer, { walk.run() }) { result, closed in
          job.cancelled = job.cancelled || closed
          self.finish(job, result)
        }
      }
    }
  }

  private func finish(_ job: Download, _ result: JSONMap) {
    job.finishing = true
    job.manager.isRetrievingLogs = false
    job.manager.currentRetrievalDevice = nil
    job.manager.close(clearDevicePtr: true) {
      var response = result
      if job.cancelled {
        response["outcome"] = "cancelled"
        response["fingerprint"] = nil
      }
      self.active = nil
      job.promise.resolve(response)
    }
  }
}

private final class Download: @unchecked Sendable {
  let manager: CoreBluetoothManager
  let promise: Promise
  var walking = false
  var cancelled = false
  var finishing = false

  init(manager: CoreBluetoothManager, promise: Promise) {
    self.manager = manager
    self.promise = promise
  }

  // A blocking open cleans up when it returns. A held walk can be stopped mid-read.
  func cancel() {
    guard !cancelled, !finishing else { return }
    cancelled = true
    if walking { manager.close(clearDevicePtr: true, completion: {}) }
  }
}
