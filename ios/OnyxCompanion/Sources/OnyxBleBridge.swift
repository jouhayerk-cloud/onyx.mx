import CoreBluetooth
import Foundation
import WebKit

/// Bridges `window.webkit.messageHandlers.onyxBle.postMessage(...)` to CoreBluetooth, because
/// WKWebView has no Web Bluetooth. Supports multiple simultaneous keyed sessions (e.g. `"printer"`
/// for Phomemo write-only labels and `"stick"` for OnyxStick bidirectional NUS JSON over GATT).
///
/// Ops:
/// - `connect` `{ deviceKey?, namePrefixes?: [String], service: uuid, characteristic: uuid, notifyCharacteristic?: uuid, peripheralId?: uuid, scanByService?: Bool, timeoutSec? }`
///     -> `{ name, peripheralId, mtu }`
/// - `write` `{ deviceKey?, data: base64 }` -> `{ ok: true }` once the bytes are handed to the radio
/// - `disconnect` `{ deviceKey? }` -> `{ ok: true }`
/// - `isConnected` `{ deviceKey? }` -> `{ connected, name?, peripheralId? }`
///
/// Emits through `OnyxHardwareHub`:
/// - `{ type: "bleNotify", deviceKey, data: base64 }` on incoming GATT notification bytes
/// - `{ type: "bleDisconnected", deviceKey }` when a peripheral drops its link
///
/// All CoreBluetooth callbacks run on the main queue, the same thread WebKit delivers messages on.
final class OnyxBleBridge: NSObject, WKScriptMessageHandlerWithReply {
    static let handlerName = "onyxBle"

    private typealias Reply = @Sendable (Any?, String?) -> Void

    private struct PendingConnect {
        let deviceKey: String
        let prefixes: [String]
        let service: CBUUID
        let characteristic: CBUUID
        let notifyCharacteristic: CBUUID?
        let peripheralId: UUID?
        let scanByService: Bool
        let reply: Reply
    }

    private struct PendingSlice {
        let data: Data
        /// Set on the last slice of a `write` message only.
        let reply: Reply?
    }

    private final class BleSession {
        let key: String
        let peripheral: CBPeripheral
        var writeCharacteristic: CBCharacteristic?
        var notifyCharacteristic: CBCharacteristic?
        var writeQueue: [PendingSlice] = []
        var awaitingWriteAck = false
        var isReady: Bool = false

        init(key: String, peripheral: CBPeripheral) {
            self.key = key
            self.peripheral = peripheral
        }
    }

    private var central: CBCentralManager?
    private var sessions: [String: BleSession] = [:]
    private var pendingConnect: PendingConnect?
    private var connectingSession: BleSession?
    private var connectTimeout: DispatchWorkItem?

    private static func keyFrom(_ body: [String: Any]) -> String {
        let raw = (body["deviceKey"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
        return (raw?.isEmpty == false) ? raw! : "printer"
    }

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
            disconnect(deviceKey: Self.keyFrom(body))
            replyHandler(["ok": true], nil)
        case "isConnected":
            let key = Self.keyFrom(body)
            let session = sessions[key]
            let connected = session?.isReady == true && session?.peripheral.state == .connected
            var result: [String: Any] = ["connected": connected, "deviceKey": key]
            if connected, let p = session?.peripheral {
                if let name = p.name { result["name"] = name }
                result["peripheralId"] = p.identifier.uuidString
            }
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
            reply(["error": "A Bluetooth connection is already in progress"], nil)
            return
        }

        let key = Self.keyFrom(body)
        let service = CBUUID(string: serviceString)
        let characteristic = CBUUID(string: characteristicString)
        let notifyChar = (body["notifyCharacteristic"] as? String)
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .flatMap { $0.isEmpty ? nil : CBUUID(string: $0) }
        let peripheralId = (body["peripheralId"] as? String).flatMap(UUID.init(uuidString:))
        let prefixes = (body["namePrefixes"] as? [String] ?? []).map { $0.uppercased() }
        let scanByService = (body["scanByService"] as? Bool) ?? prefixes.isEmpty

        // Reuse existing healthy session for this deviceKey.
        if let existing = sessions[key],
           existing.isReady,
           existing.peripheral.state == .connected,
           existing.writeCharacteristic?.uuid == characteristic,
           (notifyChar == nil || existing.notifyCharacteristic?.uuid == notifyChar) {
            let mtu = existing.peripheral.maximumWriteValueLength(for: writeType(for: existing.writeCharacteristic!))
            reply([
                "name": existing.peripheral.name ?? key,
                "peripheralId": existing.peripheral.identifier.uuidString,
                "mtu": mtu,
            ], nil)
            return
        }

        disconnect(deviceKey: key)

        pendingConnect = PendingConnect(
            deviceKey: key,
            prefixes: prefixes,
            service: service,
            characteristic: characteristic,
            notifyCharacteristic: notifyChar,
            peripheralId: peripheralId,
            scanByService: scanByService,
            reply: reply
        )

        let timeoutSec = (body["timeoutSec"] as? Double) ?? 10
        let timeout = DispatchWorkItem { [weak self] in
            self?.failConnect("No Bluetooth device found. Turn it on and keep it close to the phone.")
        }
        connectTimeout = timeout
        DispatchQueue.main.asyncAfter(deadline: .now() + timeoutSec, execute: timeout)

        // Created on first use so the Bluetooth permission prompt only appears when needed.
        if let central {
            startScanIfReady(central)
        } else {
            central = CBCentralManager(delegate: self, queue: .main)
        }
    }

    private func startScanIfReady(_ central: CBCentralManager) {
        guard let pending = pendingConnect else { return }
        switch central.state {
        case .poweredOn:
            // Fast path: reconnect directly to a previously paired peripheral UUID.
            if let uuid = pending.peripheralId,
               let known = central.retrievePeripherals(withIdentifiers: [uuid]).first,
               connectingSession == nil {
                beginConnect(peripheral: known, key: pending.deviceKey, central: central)
                return
            }
            // Phomemo printers do not always advertise their service UUID; OnyxStick always does.
            let filter: [CBUUID]? = pending.scanByService ? [pending.service] : nil
            central.scanForPeripherals(withServices: filter)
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

    private func beginConnect(peripheral: CBPeripheral, key: String, central: CBCentralManager) {
        let session = BleSession(key: key, peripheral: peripheral)
        connectingSession = session
        peripheral.delegate = self
        central.connect(peripheral)
    }

    private func failConnect(_ message: String) {
        connectTimeout?.cancel()
        connectTimeout = nil
        central?.stopScan()
        if let session = connectingSession {
            failPendingWrites(in: session, message: message)
            central?.cancelPeripheralConnection(session.peripheral)
            connectingSession = nil
        }
        if let pending = pendingConnect {
            pendingConnect = nil
            pending.reply(["error": message], nil)
        }
    }

    private func finishConnect(session: BleSession) {
        connectTimeout?.cancel()
        connectTimeout = nil
        central?.stopScan()
        session.isReady = true
        sessions[session.key] = session
        connectingSession = nil
        if let pending = pendingConnect {
            pendingConnect = nil
            let mtu = session.writeCharacteristic.map {
                session.peripheral.maximumWriteValueLength(for: writeType(for: $0))
            } ?? 20
            pending.reply([
                "name": session.peripheral.name ?? session.key,
                "peripheralId": session.peripheral.identifier.uuidString,
                "mtu": mtu,
            ], nil)
        }
    }

    // MARK: - Write

    private func write(_ body: [String: Any], reply: @escaping Reply) {
        let key = Self.keyFrom(body)
        guard let session = sessions[key],
              session.isReady,
              let characteristic = session.writeCharacteristic else {
            reply(["error": "Device is not connected"], nil)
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
        let maxLength = max(20, session.peripheral.maximumWriteValueLength(for: type))
        var offset = 0
        while offset < data.count {
            let end = min(offset + maxLength, data.count)
            session.writeQueue.append(PendingSlice(data: data.subdata(in: offset..<end), reply: end == data.count ? reply : nil))
            offset = end
        }
        pumpWrites(for: session)
    }

    private func writeType(for characteristic: CBCharacteristic) -> CBCharacteristicWriteType {
        characteristic.properties.contains(.writeWithoutResponse) ? .withoutResponse : .withResponse
    }

    private func pumpWrites(for session: BleSession) {
        guard let characteristic = session.writeCharacteristic else { return }
        if writeType(for: characteristic) == .withoutResponse {
            while !session.writeQueue.isEmpty, session.peripheral.canSendWriteWithoutResponse {
                let slice = session.writeQueue.removeFirst()
                session.peripheral.writeValue(slice.data, for: characteristic, type: .withoutResponse)
                slice.reply?(["ok": true], nil)
            }
        } else if !session.awaitingWriteAck, let slice = session.writeQueue.first {
            session.awaitingWriteAck = true
            session.peripheral.writeValue(slice.data, for: characteristic, type: .withResponse)
        }
    }

    private func failPendingWrites(in session: BleSession, message: String) {
        let pending = session.writeQueue
        session.writeQueue.removeAll()
        session.awaitingWriteAck = false
        for slice in pending { slice.reply?(["error": message], nil) }
    }

    // MARK: - Disconnect

    private func disconnect(deviceKey: String) {
        if let pending = pendingConnect, pending.deviceKey == deviceKey {
            failConnect("Connection cancelled")
        }
        if let session = sessions.removeValue(forKey: deviceKey) {
            failPendingWrites(in: session, message: "Device disconnected")
            if let notifyChar = session.notifyCharacteristic, session.peripheral.state == .connected {
                session.peripheral.setNotifyValue(false, for: notifyChar)
            }
            central?.cancelPeripheralConnection(session.peripheral)
        }
    }

    private func session(for peripheral: CBPeripheral) -> BleSession? {
        if let connecting = connectingSession, connecting.peripheral.identifier == peripheral.identifier {
            return connecting
        }
        return sessions.values.first { $0.peripheral.identifier == peripheral.identifier }
    }
}

extension OnyxBleBridge: CBCentralManagerDelegate {
    func centralManagerDidUpdateState(_ central: CBCentralManager) {
        startScanIfReady(central)
        if central.state != .poweredOn {
            let activeKeys = Array(sessions.keys)
            for key in activeKeys {
                if let session = sessions.removeValue(forKey: key) {
                    failPendingWrites(in: session, message: "Bluetooth turned off")
                }
                Task { @MainActor in
                    OnyxHardwareHub.shared.emitEvent(["type": "bleDisconnected", "deviceKey": key])
                }
            }
        }
    }

    func centralManager(
        _ central: CBCentralManager,
        didDiscover peripheral: CBPeripheral,
        advertisementData: [String: Any],
        rssi RSSI: NSNumber
    ) {
        guard let pending = pendingConnect, connectingSession == nil else { return }
        // Do not hijack a peripheral already held by another active session.
        if sessions.values.contains(where: { $0.peripheral.identifier == peripheral.identifier }) {
            return
        }
        if !pending.prefixes.isEmpty {
            let name = (advertisementData[CBAdvertisementDataLocalNameKey] as? String) ?? peripheral.name ?? ""
            let upper = name.uppercased()
            // If scanning by service UUID, allow matching even before scan response name arrives.
            if !pending.scanByService && (upper.isEmpty || !pending.prefixes.contains(where: { upper.hasPrefix($0) })) {
                return
            }
            if pending.scanByService && !upper.isEmpty && !pending.prefixes.contains(where: { upper.hasPrefix($0) }) {
                return
            }
        }

        central.stopScan()
        beginConnect(peripheral: peripheral, key: pending.deviceKey, central: central)
    }

    func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
        guard let pending = pendingConnect,
              let connecting = connectingSession,
              connecting.peripheral.identifier == peripheral.identifier else { return }
        peripheral.discoverServices([pending.service])
    }

    func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) {
        guard let connecting = connectingSession,
              connecting.peripheral.identifier == peripheral.identifier else { return }
        connectingSession = nil
        failConnect("Could not connect: \(error?.localizedDescription ?? "unknown error")")
    }

    func centralManager(_ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?) {
        if let connecting = connectingSession, connecting.peripheral.identifier == peripheral.identifier {
            connectingSession = nil
            failConnect("The device dropped the connection")
            return
        }
        if let entry = sessions.first(where: { $0.value.peripheral.identifier == peripheral.identifier }) {
            let key = entry.key
            let session = entry.value
            sessions.removeValue(forKey: key)
            let wasReady = session.isReady
            failPendingWrites(in: session, message: "Device disconnected")
            if wasReady {
                Task { @MainActor in
                    OnyxHardwareHub.shared.emitEvent(["type": "bleDisconnected", "deviceKey": key])
                }
            }
        }
    }
}

extension OnyxBleBridge: CBPeripheralDelegate {
    func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
        guard let pending = pendingConnect,
              let connecting = connectingSession,
              connecting.peripheral.identifier == peripheral.identifier else { return }
        guard error == nil, let service = peripheral.services?.first(where: { $0.uuid == pending.service }) else {
            failConnect("This device does not expose the expected BLE service")
            return
        }
        var chars = [pending.characteristic]
        if let notifyUUID = pending.notifyCharacteristic, notifyUUID != pending.characteristic {
            chars.append(notifyUUID)
        }
        peripheral.discoverCharacteristics(chars, for: service)
    }

    func peripheral(_ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
        guard let pending = pendingConnect,
              let connecting = connectingSession,
              connecting.peripheral.identifier == peripheral.identifier else { return }
        guard error == nil,
              let writeChar = service.characteristics?.first(where: { $0.uuid == pending.characteristic }),
              !writeChar.properties.isDisjoint(with: [.write, .writeWithoutResponse]) else {
            failConnect("This device does not expose a writable BLE characteristic")
            return
        }
        connecting.writeCharacteristic = writeChar

        if let notifyUUID = pending.notifyCharacteristic {
            guard let notifyChar = service.characteristics?.first(where: { $0.uuid == notifyUUID }),
                  notifyChar.properties.contains(.notify) else {
                failConnect("This device does not expose a notify BLE characteristic")
                return
            }
            connecting.notifyCharacteristic = notifyChar
            peripheral.setNotifyValue(true, for: notifyChar)
            return
        }

        finishConnect(session: connecting)
    }

    func peripheral(_ peripheral: CBPeripheral, didUpdateNotificationStateFor characteristic: CBCharacteristic, error: Error?) {
        guard let connecting = connectingSession,
              connecting.peripheral.identifier == peripheral.identifier,
              connecting.notifyCharacteristic?.uuid == characteristic.uuid else { return }
        if let error {
            failConnect("Could not subscribe to notifications: \(error.localizedDescription)")
            return
        }
        guard characteristic.isNotifying else {
            failConnect("Notifications were disabled by the device")
            return
        }
        finishConnect(session: connecting)
    }

    func peripheral(_ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?) {
        guard error == nil,
              let data = characteristic.value,
              !data.isEmpty,
              let session = session(for: peripheral),
              session.isReady,
              session.notifyCharacteristic?.uuid == characteristic.uuid else { return }
        let b64 = data.base64EncodedString()
        let key = session.key
        Task { @MainActor in
            OnyxHardwareHub.shared.emitEvent([
                "type": "bleNotify",
                "deviceKey": key,
                "data": b64,
            ])
        }
    }

    func peripheralIsReady(toSendWriteWithoutResponse peripheral: CBPeripheral) {
        if let session = session(for: peripheral) {
            pumpWrites(for: session)
        }
    }

    func peripheral(_ peripheral: CBPeripheral, didWriteValueFor characteristic: CBCharacteristic, error: Error?) {
        guard let session = session(for: peripheral),
              session.awaitingWriteAck,
              !session.writeQueue.isEmpty else { return }
        session.awaitingWriteAck = false
        let slice = session.writeQueue.removeFirst()
        if let error {
            slice.reply?(["error": "Write failed: \(error.localizedDescription)"], nil)
        } else {
            slice.reply?(["ok": true], nil)
        }
        pumpWrites(for: session)
    }
}
