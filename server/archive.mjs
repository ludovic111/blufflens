import { appendFile, mkdir, statfs } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";
import { randomUUID } from "node:crypto";
import { run, AppError } from "./media.mjs";

export const movieDir = process.platform === "darwin" ? "Movies" : "Videos";
const prefix = join(homedir(), movieDir, "Blufflens");
const stamp = (ms) => {
  const n = Math.max(0, Math.round(ms));
  return (
    [
      Math.floor(n / 3600000),
      Math.floor(n / 60000) % 60,
      Math.floor(n / 1000) % 60,
    ]
      .map((v) => String(v).padStart(2, "0"))
      .join(":") +
    "," +
    String(n % 1000).padStart(3, "0")
  );
};
export function json(data) {
  try {
    const v = JSON.parse(data.toString());
    if (v && typeof v === "object" && !Array.isArray(v)) return v;
  } catch {}
  throw new AppError("format");
}
// Only opaque IDs issued by this app can be appended to. All filenames come from these allowlists.
export class Archive {
  constructor(root = prefix) {
    this.root = root;
    this.projects = new Map();
  }
  async route(path, p, data) {
    if (path === "/archive/open") {
      const mode = p.get("mode");
      if (!["live", "voice", "bluff", "duel"].includes(mode))
        throw new AppError("format");
      const id = randomUUID();
      const name =
        new Date().toISOString().slice(0, 19).replace(/:/g, "-") +
        "Z-" +
        mode +
        "-" +
        id.slice(0, 6);
      const dir = join(this.root, name);
      await mkdir(this.root, { recursive: true, mode: 0o700 });
      await mkdir(dir, { mode: 0o700 });
      this.projects.set(id, { dir, name, files: new Map(), cue: 0, bets: 0 });
      return { id, name };
    }
    const project = this.projects.get(p.get("id"));
    if (!project) throw new AppError("archive");
    const { dir, files, name } = project;
    if (path === "/archive/event") {
      if (data.length > 8192) throw new AppError("length");
      const e = json(data);
      await appendFile(join(dir, "events.jsonl"), JSON.stringify(e) + "\n", {
        mode: 0o600,
      });
      if (
        ["speech", "bet"].includes(e.type) &&
        typeof e.text === "string" &&
        [e.start, e.end].every(Number.isFinite) &&
        e.start >= 0 &&
        e.end > e.start
      ) {
        const clean = e.text.replace(/[\x00-\x1f]/g, " ").slice(0, 400);
        await appendFile(
          join(dir, e.type === "bet" ? "bluff.srt" : "voice.srt"),
          [
            e.type === "bet" ? ++project.bets : ++project.cue,
            stamp(e.start) + " --> " + stamp(e.end),
            clean,
            "",
            "",
          ].join("\n"),
          { mode: 0o600 },
        );
      }
      return { name };
    }
    const key = p.get("file");
    if (
      !/^(?:camera|live|original|silent|final(?:-[1-9][0-9]{0,4})?|reveal-[1-9][0-9]{0,4})\.(webm|mp4|mov)$/.test(
        key,
      )
    )
      throw new AppError("archive");
    const file = join(dir, key);
    if (path === "/archive/part") {
      const index = Number(p.get("index"));
      const next = files.get(key) ?? 0;
      if (
        !Number.isSafeInteger(index) ||
        next !== index ||
        index < 0 ||
        !data.length
      )
        throw new AppError("archive");
      const { bavail, bsize } = await statfs(dir);
      if (bavail * bsize < 256 * 1024 * 1024 + data.length)
        throw new AppError("space");
      files.set(key, -1);
      await appendFile(file, data, { mode: 0o600, flag: index ? "a" : "wx" });
      files.set(key, index + 1);
      return { name };
    }
    if (path !== "/archive/finish" || !(files.get(key) > 0))
      throw new AppError("archive");
    files.set(key, -1);
    const title = key.split(".")[0];
    if (title.startsWith("final")) {
      await run(
        "ffmpeg",
        [
          "-v",
          "error",
          "-nostdin",
          "-n",
          "-protocol_whitelist",
          "file",
          "-format_whitelist",
          "mov",
          "-i",
          file,
          "-map",
          "0:a:0",
          "-c:a",
          "pcm_s16le",
          "-ar",
          "48000",
          join(dir, title + "-voice.wav"),
        ],
        undefined,
        2000,
      );
    }
    if (title === "live" || title.startsWith("reveal-")) {
      // Keep the streamed sources intact even if a transcode fails or the app closes.
      const output = title === "live" ? "montage" : title + "-edit";
      await run(
        "ffmpeg",
        [
          "-hide_banner",
          "-loglevel",
          "error",
          "-nostdin",
          "-n",
          "-protocol_whitelist",
          "file",
          "-format_whitelist",
          "matroska,webm,mov",
          "-threads",
          "2",
          "-i",
          file,
          "-map",
          "0:v:0",
          "-map",
          "0:a:0?",
          "-map_metadata",
          "-1",
          "-c:v",
          "libx264",
          "-pix_fmt",
          "yuv420p",
          "-preset",
          "veryfast",
          "-crf",
          "18",
          "-threads",
          "2",
          "-c:a",
          "aac",
          "-b:a",
          "192k",
          "-movflags",
          "+faststart",
          join(dir, output + ".mp4"),
          ...(p.get("audio") === "1"
            ? [
                "-map",
                "0:a:0",
                "-c:a",
                "pcm_s16le",
                "-ar",
                "48000",
                join(dir, output + "-voice.wav"),
              ]
            : []),
        ],
        undefined,
        10000,
        1800000,
      );
    }
    return { name };
  }
}
