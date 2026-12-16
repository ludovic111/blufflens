import { spawn } from "node:child_process";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const limit = 80 * 1024 * 1024;
export const seconds = 15;
export class AppError extends Error {}
export function run(command, args, signal, cap = limit, timeout = 35000) {
  return new Promise((resolve, reject) => {
    const proc = spawn(command, args, {
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
      signal,
      timeout,
    });
    let size = 0;
    const chunks = [];
    proc.stdout.on("data", (b) => {
      size += b.length;
      if (size > cap) proc.kill();
      else chunks.push(b);
    });
    proc.once("error", (err) =>
      reject(new AppError(err.code === "ENOENT" ? "tool" : "media")),
    );
    proc.once("close", (code) =>
      code === 0 && size <= cap
        ? resolve(Buffer.concat(chunks))
        : reject(new AppError("media")),
    );
  });
}
export async function withClip(body, signal, fn) {
  const dir = await mkdtemp(join(tmpdir(), "blufflens-"));
  try {
    const file = join(dir, "take.mp4");
    await writeFile(file, body, { mode: 0o600 });
    const common = [
      "-hide_banner",
      "-loglevel",
      "error",
      "-protocol_whitelist",
      "file",
      "-format_whitelist",
      "mov,matroska,webm",
    ];
    const info = JSON.parse(
      await run(
        "ffprobe",
        [
          ...common,
          "-show_entries",
          "stream=codec_type,width,height,avg_frame_rate:format=duration",
          "-of",
          "json",
          file,
        ],
        signal,
        256000,
      ),
    );
    const v = info.streams.find((s) => s.codec_type === "video");
    if (!v || v.width * v.height > 10e6) throw new AppError("media");
    const duration = Number(info.format.duration);
    if (duration > seconds + 0.6) throw new AppError("length");
    return await fn({ file, dir, info, v, duration, common, signal });
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}
export function mute(body, signal) {
  return withClip(body, signal, async ({ file, dir, common }) => {
    const output = join(dir, "out.mp4");
    await run(
      "ffmpeg",
      [
        ...common,
        "-nostdin",
        "-threads",
        "2",
        "-i",
        file,
        "-t",
        String(seconds + 0.3),
        "-map",
        "0:v:0",
        "-map_metadata",
        "-1",
        "-map_chapters",
        "-1",
        "-an",
        "-sn",
        "-dn",
        "-vf",
        "scale=1280:720:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1,fps=25",
        "-pix_fmt",
        "yuv420p",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-threads",
        "2",
        "-crf",
        "19",
        "-movflags",
        "+faststart",
        output,
      ],
      signal,
    );
    const data = await readFile(output);
    if (data.length < 700) throw new AppError("media");
    return data;
  });
}
export function checkMuted({ info, duration }) {
  if (info.streams.length !== 1 || !Number.isFinite(duration) || duration <= 0)
    throw new AppError("mute");
}
