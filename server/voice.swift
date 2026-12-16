// Optional persistent speech renderer for macOS. Audio never touches a microphone.
import AVFoundation
import Foundation

struct Line: Decodable { let text, lang: String }
let voice = AVSpeechSynthesizer()

func render(_ line: Line, _ done: @escaping (String) -> Void) {
    let utterance = AVSpeechUtterance(string: line.text)
    utterance.voice = AVSpeechSynthesisVoice(language: line.lang == "fr" ? "fr-FR" : "en-US")
    utterance.rate = AVSpeechUtteranceDefaultSpeechRate
    var audio = Data()
    var rate: UInt32 = 22050
    var finished = false
    voice.write(utterance) { buffer in
        if finished { return }
        guard let pcm = buffer as? AVAudioPCMBuffer, pcm.frameLength > 0 else {
            finished = true
            var wave = Data()
            func tag(_ s: String) { wave.append(contentsOf: s.utf8) }
            func put<T: FixedWidthInteger>(_ n: T) {
                withUnsafeBytes(of: n.littleEndian) { wave.append(contentsOf: $0) }
            }
            tag("RIFF"); put(UInt32(36 + audio.count)); tag("WAVEfmt ")
            put(UInt32(16)); put(UInt16(1)); put(UInt16(1))
            put(rate); put(rate * 2); put(UInt16(2)); put(UInt16(16))
            tag("data"); put(UInt32(audio.count)); wave.append(audio)
            done(audio.isEmpty ? "" : wave.base64EncodedString())
            return
        }
        rate = UInt32(pcm.format.sampleRate)
        if let samples = pcm.floatChannelData?[0] {
            var ints = [Int16](repeating: 0, count: Int(pcm.frameLength))
            for i in ints.indices {
                ints[i] = Int16(max(-1, min(1, samples[i * pcm.stride])) * 32767)
            }
            ints.withUnsafeBytes { audio.append(contentsOf: $0) }
        } else if let samples = pcm.int16ChannelData?[0] {
            audio.append(UnsafeRawPointer(samples).assumingMemoryBound(to: UInt8.self), count: Int(pcm.frameLength)*2)
        }
    }
}
let reader = DispatchQueue(label: "speech.input")
reader.async {
    while let text = readLine() {
        guard let line = try? JSONDecoder().decode(Line.self, from: Data(text.utf8)) else { print(""); fflush(stdout); continue }
        let ready = DispatchSemaphore(value: 0)
        DispatchQueue.main.async {
            render(line) { output in
                print(output)
                fflush(stdout)
                ready.signal()
            }
        }
        if ready.wait(timeout: .now() + 18) == .timedOut { exit(1) }
    }
    exit(0)
}
RunLoop.main.run()
