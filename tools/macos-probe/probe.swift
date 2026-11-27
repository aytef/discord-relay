// Machbarkeitsprobe für die macOS-Version: Ton einzelner Programme per Core-Audio-Prozess-Tap aufnehmen und dabei
// wahlweise am Mac stumm schalten. Wegwerf-Werkzeug, kein Teil der App.
//
//   list                          Programme, die Core Audio kennt
//   tap <Filter> [Optionen]       alle Prozesse, deren Bundle-Kennung <Filter> enthält (oder mit dieser PID)
//   except <Filter> [Optionen]    alles AUSSER diesen Prozessen
//   Optionen: --mute (am Mac stumm), --seconds N (Standard 10), --wav Datei
import AppKit
import AudioToolbox
import CoreAudio
import Foundation

setvbuf(stdout, nil, _IOLBF, 0)

func fail(_ text: String) -> Never { print("FEHLER: \(text)"); exit(1) }

func code(_ status: OSStatus) -> String {
    let n = UInt32(bitPattern: status)
    let bytes = [24, 16, 8, 0].map { UInt8((n >> UInt32($0)) & 0xff) }
    let text = bytes.allSatisfy { $0 >= 32 && $0 < 127 } ? " '\(String(decoding: bytes, as: UTF8.self))'" : ""
    return "\(status)\(text)"
}

func check(_ status: OSStatus, _ what: String) {
    if status != noErr { fail("\(what): OSStatus \(code(status))") }
}

func address(_ selector: AudioObjectPropertySelector) -> AudioObjectPropertyAddress {
    AudioObjectPropertyAddress(mSelector: selector, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
}

/// Eine Eigenschaft fester Größe lesen; `nil`, wenn Core Audio sie nicht liefert.
func read<T>(_ object: AudioObjectID, _ selector: AudioObjectPropertySelector, _ initial: T) -> T? {
    var a = address(selector)
    var value = initial
    var size = UInt32(MemoryLayout<T>.size)
    let status = withUnsafeMutablePointer(to: &value) { AudioObjectGetPropertyData(object, &a, 0, nil, &size, $0) }
    return status == noErr ? value : nil
}

func readString(_ object: AudioObjectID, _ selector: AudioObjectPropertySelector) -> String {
    let value: Unmanaged<CFString>?? = read(object, selector, Optional<Unmanaged<CFString>>.none)
    guard let wrapped = value, let string = wrapped else { return "" }
    return string.takeRetainedValue() as String
}

struct AudioProcess {
    let object: AudioObjectID
    let pid: pid_t
    let bundle: String
    let name: String
    let playing: Bool
}

func processes() -> [AudioProcess] {
    let system = AudioObjectID(kAudioObjectSystemObject)
    var a = address(kAudioHardwarePropertyProcessObjectList)
    var size: UInt32 = 0
    check(AudioObjectGetPropertyDataSize(system, &a, 0, nil, &size), "Prozessliste (Größe)")
    var ids = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
    check(AudioObjectGetPropertyData(system, &a, 0, nil, &size, &ids), "Prozessliste")
    return ids.map { id in
        let pid: pid_t = read(id, kAudioProcessPropertyPID, pid_t(-1)) ?? -1
        let running: UInt32 = read(id, kAudioProcessPropertyIsRunningOutput, UInt32(0)) ?? 0
        return AudioProcess(object: id, pid: pid, bundle: readString(id, kAudioProcessPropertyBundleID),
                       name: NSRunningApplication(processIdentifier: pid)?.localizedName ?? "", playing: running != 0)
    }
}

func describe(_ p: AudioProcess) -> String { "\(p.playing ? "♪" : " ") \(p.pid)\t\(p.bundle.isEmpty ? "(ohne Kennung)" : p.bundle)\t\(p.name)" }

// MARK: Aufnahme

final class Meter {
    private let lock = NSLock()
    private var peak: Float = 0, squares: Double = 0, count = 0
    private(set) var totalPeak: Float = 0
    private var totalSquares: Double = 0, totalCount = 0
    var samples: [Float] = []
    var keep = false
    var buffersSeen = 0

    func add(_ data: UnsafeBufferPointer<Float>) {
        lock.lock(); defer { lock.unlock() }
        for s in data {
            let v = abs(s)
            peak = max(peak, v); totalPeak = max(totalPeak, v)
            squares += Double(s) * Double(s)
        }
        count += data.count
        if keep { samples.append(contentsOf: data) }
    }

    func takeSecond() -> (peak: Float, rms: Double, count: Int) {
        lock.lock(); defer { lock.unlock() }
        let result = (peak, count > 0 ? (squares / Double(count)).squareRoot() : 0, count)
        totalSquares += squares; totalCount += count
        peak = 0; squares = 0; count = 0
        return result
    }

    var total: (rms: Double, count: Int) { (totalCount > 0 ? (totalSquares / Double(totalCount)).squareRoot() : 0, totalCount) }
}

func db(_ value: Double) -> String { value > 0 ? String(format: "%6.1f dB", 20 * log10(value)) : "  Stille " }

func writeWav(_ path: String, _ samples: [Float], rate: Double, channels: Int) throws {
    var data = Data()
    func text(_ s: String) { data.append(contentsOf: Array(s.utf8)) }
    func u32(_ v: Int) { withUnsafeBytes(of: UInt32(v).littleEndian) { data.append(contentsOf: $0) } }
    func u16(_ v: Int) { withUnsafeBytes(of: UInt16(v).littleEndian) { data.append(contentsOf: $0) } }
    let bytes = samples.count * 4
    text("RIFF"); u32(36 + bytes); text("WAVEfmt "); u32(16); u16(3); u16(channels); u32(Int(rate))
    u32(Int(rate) * channels * 4); u16(channels * 4); u16(32); text("data"); u32(bytes)
    samples.withUnsafeBytes { data.append(contentsOf: $0) }
    try data.write(to: URL(fileURLWithPath: path))
}

func capture(filter: String, except: Bool, mute: Bool, seconds: Int, wav: String?) {
    let all = processes()
    let chosen = all.filter { String($0.pid) == filter || $0.bundle.localizedCaseInsensitiveContains(filter) }
    if chosen.isEmpty { fail("Kein Prozess passt zu „\(filter)“. „list“ zeigt alle; vorher dort etwas abspielen.") }
    print(except ? "Aufgenommen wird alles AUSSER:" : "Aufgenommen wird:")
    chosen.forEach { print("  " + describe($0)) }
    print("Am Mac stumm: \(mute ? "ja" : "nein")")

    let ids = chosen.map(\.object)
    let tapDescription = except ? CATapDescription(stereoGlobalTapButExcludeProcesses: ids) : CATapDescription(stereoMixdownOfProcesses: ids)
    tapDescription.uuid = UUID()
    tapDescription.name = "Relay-Probe"
    tapDescription.isPrivate = true
    tapDescription.muteBehavior = mute ? .mutedWhenTapped : .unmuted

    var tap = AudioObjectID(kAudioObjectUnknown)
    check(AudioHardwareCreateProcessTap(tapDescription, &tap), "Tap anlegen")

    var aggregate = AudioObjectID(kAudioObjectUnknown)
    var ioProc: AudioDeviceIOProcID?
    // genau diese Reihenfolge: anhalten, IOProc, Aggregatgerät, Tap
    func cleanUp() {
        if aggregate != kAudioObjectUnknown {
            if let proc = ioProc {
                AudioDeviceStop(aggregate, proc)
                AudioDeviceDestroyIOProcID(aggregate, proc)
                ioProc = nil
            }
            AudioHardwareDestroyAggregateDevice(aggregate)
            aggregate = AudioObjectID(kAudioObjectUnknown)
        }
        AudioHardwareDestroyProcessTap(tap)
    }
    func abort(_ status: OSStatus, _ what: String) {
        if status != noErr { cleanUp(); fail("\(what): OSStatus \(code(status))") }
    }

    guard let format: AudioStreamBasicDescription = read(tap, kAudioTapPropertyFormat, AudioStreamBasicDescription()) else { cleanUp(); fail("Format des Taps nicht lesbar") }
    let interleaved = format.mFormatFlags & kAudioFormatFlagIsNonInterleaved == 0
    print("Format: \(Int(format.mSampleRate)) Hz, \(format.mChannelsPerFrame) Kanäle, \(format.mBitsPerChannel) Bit, \(interleaved ? "verschränkt" : "getrennt")")
    if format.mFormatFlags & kAudioFormatFlagIsFloat == 0 || format.mBitsPerChannel != 32 { cleanUp(); fail("Erwartet war 32-Bit-Float") }

    let system = AudioObjectID(kAudioObjectSystemObject)
    guard let output: AudioDeviceID = read(system, kAudioHardwarePropertyDefaultOutputDevice, AudioDeviceID(0)) else { cleanUp(); fail("Kein Ausgabegerät") }
    let outputUID = readString(output, kAudioDevicePropertyDeviceUID)
    print("Ausgabegerät: \(readString(output, kAudioObjectPropertyName))")

    let aggregateDescription: [String: Any] = [
        kAudioAggregateDeviceNameKey: "Relay-Probe",
        kAudioAggregateDeviceUIDKey: UUID().uuidString,
        kAudioAggregateDeviceMainSubDeviceKey: outputUID,
        kAudioAggregateDeviceIsPrivateKey: true,
        kAudioAggregateDeviceIsStackedKey: false,
        kAudioAggregateDeviceTapAutoStartKey: true,
        kAudioAggregateDeviceSubDeviceListKey: [[kAudioSubDeviceUIDKey: outputUID]],
        kAudioAggregateDeviceTapListKey: [[kAudioSubTapDriftCompensationKey: true, kAudioSubTapUIDKey: tapDescription.uuid.uuidString]],
    ]
    abort(AudioHardwareCreateAggregateDevice(aggregateDescription as CFDictionary, &aggregate), "Aggregatgerät anlegen")

    let meter = Meter()
    meter.keep = wav != nil
    let channels = Int(format.mChannelsPerFrame)
    let queue = DispatchQueue(label: "relay.probe", qos: .userInteractive)
    abort(AudioDeviceCreateIOProcIDWithBlock(&ioProc, aggregate, queue) { _, input, _, _, _ in
        let list = UnsafeMutableAudioBufferListPointer(UnsafeMutablePointer(mutating: input))
        meter.buffersSeen = list.count
        // hat das Ausgabegerät selbst Eingänge (Headset), stehen diese vorn: der Tap liegt hinten
        let wanted = interleaved ? 1 : channels
        guard list.count >= wanted else { return }
        let parts = (list.count - wanted..<list.count).map { i in
            UnsafeBufferPointer(start: list[i].mData?.assumingMemoryBound(to: Float.self),
                                count: list[i].mData == nil ? 0 : Int(list[i].mDataByteSize) / MemoryLayout<Float>.size)
        }
        if interleaved { meter.add(parts[0]); return }
        var mixed: [Float] = []
        for frame in 0..<(parts.map(\.count).min() ?? 0) { for part in parts { mixed.append(part[frame]) } }
        mixed.withUnsafeBufferPointer { meter.add($0) }
    }, "IOProc anlegen")
    abort(AudioDeviceStart(aggregate, ioProc), "Aufnahme starten")

    var elapsed = 0
    func finish() -> Never {
        _ = meter.takeSecond()
        cleanUp()
        let total = meter.total
        print("\nErgebnis: Spitze \(db(Double(meter.totalPeak))), Mittel \(db(total.rms)), \(total.count / max(channels, 1)) Frames, \(meter.buffersSeen) Puffer je Aufruf")
        if total.count == 0 { print("→ Es kamen GAR KEINE Daten.") }
        else if meter.totalPeak == 0 { print("→ Nur Stille. Entweder fehlt die Freigabe zur Tonaufnahme, oder es lief gerade nichts.") }
        if let path = wav {
            do { try writeWav(path, meter.samples, rate: format.mSampleRate, channels: channels); print("Aufnahme gespeichert: \(path)") }
            catch { print("WAV nicht geschrieben: \(error)") }
        }
        print("Tap entfernt. Der Ton am Mac sollte jetzt wie vorher sein.")
        exit(0)
    }

    signal(SIGINT, SIG_IGN)
    let interrupt = DispatchSource.makeSignalSource(signal: SIGINT, queue: .main)
    interrupt.setEventHandler { finish() }
    interrupt.resume()
    let timer = DispatchSource.makeTimerSource(queue: .main)
    timer.schedule(deadline: .now() + 1, repeating: 1)
    timer.setEventHandler {
        elapsed += 1
        let second = meter.takeSecond()
        print("\(String(format: "%2d", elapsed)) s  Spitze \(db(Double(second.peak)))  Mittel \(db(second.rms))  Werte \(second.count)")
        if elapsed >= seconds { finish() }
    }
    timer.resume()
    withExtendedLifetime((interrupt, timer)) { dispatchMain() }
}

// MARK: Aufruf

var arguments = Array(CommandLine.arguments.dropFirst())
switch arguments.first {
case "list":
    processes().sorted { ($0.playing ? 0 : 1, $0.bundle) < ($1.playing ? 0 : 1, $1.bundle) }.forEach { print(describe($0)) }
case "tap", "except":
    let except = arguments.removeFirst() == "except"
    guard !arguments.isEmpty else { fail("Filter fehlt") }
    let filter = arguments.removeFirst()
    if filter.isEmpty { fail("Filter fehlt") }
    var mute = false, seconds = 10, wav: String?
    while !arguments.isEmpty {
        switch arguments.removeFirst() {
        case "--mute": mute = true
        case "--seconds" where !arguments.isEmpty: seconds = min(max(Int(arguments.removeFirst()) ?? 10, 1), 60)
        case "--wav" where !arguments.isEmpty: wav = arguments.removeFirst()
        case let other: fail("Unbekannte Option \(other)")
        }
    }
    capture(filter: filter, except: except, mute: mute, seconds: seconds, wav: wav)
default:
    print("Aufruf: list | tap <Filter> [--mute] [--seconds N] [--wav Datei] | except <Filter> [--mute] …")
}
