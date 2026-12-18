import CoreBluetooth
import Foundation
import WebKit

/// Bridges `window.webkit.messageHandlers.onyxBle.postMessage(...)` to CoreBluetooth, because
/// WKWebView has no Web Bluetooth. The page keeps its own Phomemo encoder (`src/utils/PhomemoM110.ts`);
/// native only connects and writes bytes.
///
/// Ops:
/// - `connect` `{ namePrefixes: [String], service: uuid, characteristic: uuid, timeoutSec? }` -> `{ name }`
/// - `write` `{ data: base64 }` -> `{ ok: true }` once the bytes are handed to the radio
/// - `disconnect` -> `{ ok: true }`
/// - `isConnected` -> `{ connected, name? }`
///
/// Emits `{ type: "bleDisconnected" }` through `OnyxHardwareHub` when the printer drops the link.
/// All CoreBluetooth callbacks run on the main queue, the same thread WebKit delivers messages on.
final class OnyxBleBridge: NSObject, WKScriptMessageHandlerWithReply {
    static let handlerName = "onyxBle"

    private typealias Reply = @Sendable (Any?, String?) -> Void

    private struct PendingConnect {
        let prefixes: [String]
        let service: CBUUID
        let characteristic: CBUUID
        let reply: Reply
    }

    private struct PendingSlice {
        let data: Data
        /// Set on the last slice of a `write` message only.
        let reply: Reply?
    }

    private var central: CBCentralManager?
    private var peripheral: CBPeripheral?
    private var writeCharacteristic: CBCharacteristic?
    private var pendingConnect: PendingConnect?
    private var connectTimeout: DispatchWorkItem?
    private var writeQueue: [PendingSlice] = []
    private var awaitingWriteAck = false

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage,
        replyHandler: @escaping @Sendable (Any?, String?) -> Void
    ) {
        guard let body = message.body as? [String: Any], let op = body["op"] as? String else {
            replyHandler(["error": "Invalid message format: expected JSON dictionary with 'op'"], nil)
            return
        }

        switch op {
        case "connect":
            connect(body, reply: replyHandler)
        case "write":
            write(body, reply: replyHandler)
        case "disconnect":
            disconnect()
            replyHandler(["ok": true], nil)
        case "isConnected":
            var result: [String: Any] = ["connected": writeCharacteristic != nil]
            if let name = peripheral?.name { result["name"] = name }
            replyHandler(result, nil)
        default:
            replyHandler(["error": "Unknown op: \(op)"], nil)
        }
    }

    // MARK: - Connect

    private func connect(_ body: [String: Any], reply: @escaping Reply) {
        guard let serviceString = body["service"] as? String,
              let characteristicString = body["characteristic"] as? String else {
            reply(["error": "connect needs 'service' and 'characteristic' UUIDs"], nil)
            return
        }
        guard pendingConnect == nil else {
            reply(["error": "A printer connection is already in progress"], nil)
            return
        }
        let service = CBUUID(string: serviceString)
        let characteristic = CBUUID(string: characteristicString)

        // Already connected to a printer with this characteristic: reuse it.
        if let peripheral, peripheral.state == .connected,
           let current = writeCharacteristic, current.uuid == characteristic {
            reply(["name": peripheral.name ?? "Printer"], nil)
            return
        }
        disconnect()

        let prefixes = (body["namePrefixes"] as? [String] ?? []).map { $0.uppercased() }
        pendingConnect = PendingConnect(prefixes: prefixes, service: service, characteristic: characteristic, reply: reply)

        let timeoutSec = (body["timeoutSec"] as? Double) ?? 10
        let timeout = DispatchWorkItem { [weak self] in
            self?.failConnect("No printer found. Turn it on and keep it close to the phone.")
        }
        connectTimeout = timeout
        DispatchQueue.main.asyncAfter(deadline: .now() + timeoutSec, execute: timeout)

        // Created on first use so the Bluetooth permission prompt only appears when printing.
        if let central {
            startScanIfReady(central)
        } else {
            central = CBCentralManager(delegate: self, queue: .main)
        }
    }

    private func startScanIfReady(_ central: CBCentralManager) {
        guard pendingConnect != nil else { return }
        switch central.state {
        case .poweredOn:
            // Phomemo printers do not always advertise their service UUID, so match by name.
            // shortcut: connects to the first name match, no device picker; add a picker if several printers share a room.
            central.scanForPeripherals(withServices: nil)
        case .unauthorized:
            failConnect("Bluetooth permission is off for Onyx Companion. Turn it on in Settings.")
        case .poweredOff:
            failConnect("Bluetooth is off.")
        case .unsupported:
            failConnect("This device does not support Bluetooth LE.")
        default:
            break // .unknown / .resetting: wait for the next state update
        }
    }

    private func failConnect(_ message: String) {
        connectTimeout?.cancel()
        connectTimeout = nil
        central?.stopScan()
        if let pending = pendingConnect {
            pendingConnect = nil
            pending.reply(["error": message], nil)
        }
        if writeCharacteristic == nil, let peripheral {
            central?.cancelPeripheralConnection(peripheral)
            self.peripheral = nil
        }
    }

    private func finishConnect() {
        connectTimeout?.cancel()
        connectTimeout = nil
        if let pending = pendingConnect {
            pendingConnect = nil
            pending.reply(["name": peripheral?.name ?? "Printer"], nil)
        }
    }

    // MARK: - Write

    private func write(_ body: [String: Any], reply: @escaping Reply) {
        guard let peripheral, let characteristic = writeCharacteristic else {
            reply(["error": "Printer is not connected"], nil)
            return
        }
        guard let base64 = body["data"] as? String, let data = Data(base64Encoded: base64) else {
            reply(["error": "write needs base64 'data'"], nil)
            return
        }
        guard !data.isEmpty else {
            reply(["ok": true], nil)
            return
        }

        let type = writeType(for: characteristic)
        let maxLength = max(20, peripheral.maximumWriteValueLength(for: type))
        var offset = 0
        while offset < data.count {
            let end = min(offset + maxLength, data.count)
            writeQueue.append(PendingSlice(data: data.subdata(in: offset..<end), reply: end == data.count ? reply : nil))
            offset = end
        }
        pumpWrites()
    }

    private func writeType(for characteristic: CBCharacteristic) -> CBCharacteristicWriteType {
        characteristic.properties.contains(.writeWithoutResponse) ? .withoutResponse : .withResponse
    }

    private func pumpWrites() {
        guard let peripheral, let characteristic = writeCharacteristic else { return }
        if writeType(for: characteristic) == .withoutResponse {
            // Respect CoreBluetooth flow control; peripheralIsReady(toSendWriteWithoutResponse:) resumes.
            while !writeQueue.isEmpty, peripheral.canSendWriteWithoutResponse {
                let slice = writeQueue.removeFirst()
                peripheral.writeValue(slice.data, for: characteristic, type: .withoutResponse)
                slice.reply?(["ok": true], nil)
            }
        } else if !awaitingWriteAck, let slice = writeQueue.first {
            awaitingWriteAck = true
            peripheral.writeValue(slice.data, for: characteristic, type: .withResponse)
        }
    }

    private func failPendingWrites(_ message: String) {
        let pending = writeQueue
        writeQueue.removeAll()
        awaitingWriteAck = false
        for slice in pending { slice.reply?(["error": message], nil) }
    }

    // MARK: - Disconnect

    private func disconnect() {
        failPendingWrites("Printer disconnected")
        if let peripheral {
            central?.cancelPeripheralConnection(peripheral)
        }
        peripheral = nil
        writeCharacteristic = nil
    }
}

extension OnyxBleBridge: CBCentralManagerDelegate {
    func centralManagerDidUpdateState(_ central: CBCentralManager) {
        startScanIfReady(central)
        if central.state != .poweredOn, writeCharacteristic != nil {
            disconnect()
            Task { @MainActor in OnyxHardwareHub.shared.emitEvent(["type": "bleDisconnected"]) }
        }
    }

    func centralManager(
        _ central: CBCentralManager,
        didDiscover peripheral: CBPeripheral,
        advertisementData: [String: Any],
        rssi RSSI: NSNumber
    ) {
        guard let pending = pendingConnect, self.peripheral == nil else { return }
        let name = (advertisementData[CBAdvertisementDataLocalNameKey] as? String) ?? peripheral.name ?? ""
        let upper = name.uppercased()
        guard !upper.isEmpty,
              pending.prefixes.isEmpty || pending.prefixes.contains(where: { upper.hasPrefix($0) }) else { return }

        central.stopScan()
        self.peripheral = peripheral
        peripheral.delegate = self
        central.connect(peripheral)
    }

    func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
        guard let pending = pendingConnect else { return }
        peripheral.discoverServices([pending.service])
    }

    func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) {
        self.peripheral = nil
        failConnect("Could not connect to the printer: \(error?.localizedDescription ?? "unknown error")")
    }

    func centralManager(_ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?) {
        guard peripheral == self.peripheral else { return }
        let wasReady = writeCharacteristic != nil
        failPendingWrites("Printer disconnected")
        self.peripheral = nil
        writeCharacteristic = nil
        if pendingConnect != nil {
            failConnect("The printer dropped the connection")
        } else if wasReady {
            Task { @MainActor in OnyxHardwareHub.shared.emitEvent(["type": "bleDisconnected"]) }
        }
    }
}

extension OnyxBleBridge: CBPeripheralDelegate {
    func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
        guard let pending = pendingConnect else { return }
        guard error == nil, let service = peripheral.services?.first(where: { $0.uuid == pending.service }) else {
            failConnect("This printer does not expose the expected print service")
            return
        }
        peripheral.discoverCharacteristics([pending.characteristic], for: service)
    }

    func peripheral(_ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
        guard let pending = pendingConnect else { return }
        guard error == nil,
              let characteristic = service.characteristics?.first(where: { $0.uuid == pending.characteristic }),
              !characteristic.properties.isDisjoint(with: [.write, .writeWithoutResponse]) else {
            failConnect("This printer does not expose a writable print characteristic")
            return
        }
        writeCharacteristic = characteristic
        finishConnect()
    }

    func peripheralIsReady(toSendWriteWithoutResponse peripheral: CBPeripheral) {
        pumpWrites()
    }

    func peripheral(_ peripheral: CBPeripheral, didWriteValueFor characteristic: CBCharacteristic, error: Error?) {
        guard awaitingWriteAck, !writeQueue.isEmpty else { return }
        awaitingWriteAck = false
        let slice = writeQueue.removeFirst()
        if let error {
            slice.reply?(["error": "Write failed: \(error.localizedDescription)"], nil)
        } else {
            slice.reply?(["ok": true], nil)
        }
        pumpWrites()
    }
}
