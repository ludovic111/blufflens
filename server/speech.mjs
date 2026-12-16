import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { AppError } from "./media.mjs";

const mac = process.platform === "darwin";
const workerPath = fileURLToPath(new URL("./voice-worker", import.meta.url));
const hasWorker = mac && existsSync(workerPath);
export const nativeAudio =
  mac ||
  process.platform === "win32" ||
  [
    "/usr/bin/espeak",
    "/usr/bin/espeak-ng",
    "/run/current-system/sw/bin/espeak-ng",
  ].some((p) => existsSync(p));

export class Speech {
  // One renderer per app. Jobs are FIFO. Never interpolate external text into a command.
  queue = Promise.resolve();
  pending = 0;
  speak(raw, lang, signal) {
    if (
      typeof raw !== "string" ||
      raw.length > 400 ||
      !raw.trim() ||
      this.pending >= 8
    )
      throw new AppError("voice");
    const text = raw.replace(/[\[\]\x00-\x1f]/g, " ").trim();
    this.pending++;
    const task = this.queue.then(async () => {
      signal.throwIfAborted();
      if (hasWorker) {
        try {
          return await this.render(text, lang);
        } catch {
          this.close();
        }
      }
      return await fallback(text, lang, signal);
    });
    this.queue = task.then(
      () => this.pending--,
      () => this.pending--,
    );
    return task;
  }
  render(text, lang) {
    if (!this.worker) {
      const worker = (this.worker = spawn(workerPath, [], {
        stdio: ["pipe", "pipe", "ignore"],
      }));
      this.reader = createInterface({ input: worker.stdout });
      worker.stdin.on("error", () => {
        worker.kill();
      });
      worker.once("error", () => this.reader?.close());
      worker.once("close", () => {
        if (this.worker === worker) this.worker = null;
      });
    }
    return new Promise((resolve, reject) => {
      const r = this.reader;
      const fail = () => {
        clean();
        reject(new AppError("voice"));
      };
      const read = (line) => {
        clean();
        const wav = Buffer.from(line, "base64");
        if (wav.length > 44 && wav.toString("ascii", 0, 4) === "RIFF")
          resolve(wav);
        else fail();
      };
      const clean = () => {
        clearTimeout(timer);
        r.off("close", fail);
        r.off("line", read);
      };
      const timer = setTimeout(fail, 16000);
      r.once("close", fail);
      r.once("line", read);
      this.worker.stdin.write(JSON.stringify({ text, lang }) + "\n");
    });
  }
  close() {
    this.worker?.kill();
    this.worker = null;
  }
}

async function fallback(text, lang, signal) {
  const dir = await mkdtemp(join(tmpdir(), "blufflens-say-"));
  try {
    const out = join(dir, "voice.wav");
    const fr = lang === "fr";
    const [bin, ...args] = mac
      ? [
          "/usr/bin/say",
          "-v",
          fr ? "Thomas" : "Samantha",
          "--file-format=WAVE",
          "--data-format=LEI16@24000",
          "-o",
          out,
          "-f",
          "-",
        ]
      : process.platform === "win32"
        ? [
            "powershell.exe",
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            `Add-Type -AssemblyName System.Speech; $s=New-Object System.Speech.Synthesis.SpeechSynthesizer; [Console]::InputEncoding=[Text.Encoding]::UTF8; $s.SetOutputToWaveFile("voice.wav"); $s.Speak([Console]::In.ReadToEnd()); $s.Dispose()`,
          ]
        : [
            existsSync("/usr/bin/espeak") ? "espeak" : "espeak-ng",
            "-v",
            fr ? "fr" : "en",
            "-w",
            out,
            "--stdin",
          ];
    await new Promise((resolve, reject) => {
      const child = spawn(bin, args, {
        cwd: dir,
        stdio: ["pipe", "ignore", "ignore"],
        windowsHide: true,
        signal,
        timeout: 18000,
      });
      child.once("error", reject);
      child.stdin.on("error", () => {});
      child.once("close", (n) => (n === 0 ? resolve() : reject()));
      child.stdin.end(text);
    });
    const audio = await readFile(out);
    if (audio.length <= 44) throw Error();
    return audio;
  } catch {
    throw new AppError("voice");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
