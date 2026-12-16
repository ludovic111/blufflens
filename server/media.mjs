import { spawn } from "node:child_process";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const limit = 80 * 1024 * 1024;
export const seconds = 15;
export class AppError extends Error {}
export function run(command, args, signal, cap = limit) {
  return new Promise((resolve, reject) => {
    const proc = spawn(command, args, {
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
      signal,
      timeout: 35000,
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
// Respond only to bounded frame requests for the current recording.
export async function readFrames(clip, req) {
  const { file, v, duration, common, signal } = clip;
  const start = req.start_seconds ?? 0,
    end = Math.min(duration, req.end_seconds ?? duration),
    f = req.frames || {};
  const fps = f.fps ?? 8;
  const finite = (n) => typeof n === "number" && Number.isFinite(n);
  if (
    ![start, end, fps].every(finite) ||
    start < 0 ||
    start >= end ||
    fps <= 0 ||
    fps > 60 ||
    (end - start) * fps > 420
  )
    throw new AppError("range");
  const filters = ["fps=" + fps];
  if (f.crop) {
    const { x, y, width, height } = f.crop;
    if (
      ![x, y, width, height].every(Number.isInteger) ||
      Math.min(x, y) < 0 ||
      Math.min(width, height) < 2 ||
      x + width > v.width ||
      y + height > v.height
    )
      throw new AppError("crop");
    filters.push("crop=" + [width, height, x, y].join(":"));
  }
  if (f.size) {
    const { width, height } = f.size;
    if (
      ![width, height].every(Number.isInteger) ||
      Math.min(width, height) < 2 ||
      width * height > 2200000
    )
      throw new AppError("size");
    filters.push("scale=" + width + ":" + height);
  }
  const data = await run(
    "ffmpeg",
    [
      ...common,
      "-nostdin",
      "-threads",
      "2",
      "-ss",
      String(start),
      "-i",
      file,
      "-t",
      String(end - start),
      "-vf",
      filters.join(","),
      "-an",
      "-threads",
      "2",
      "-f",
      "image2pipe",
      "-c:v",
      "mjpeg",
      "-q:v",
      "4",
      "pipe:1",
    ],
    signal,
    24 * 1024 * 1024,
  );
  let offset = 0;
  const frames = [];
  while (offset < data.length) {
    const finish = data.indexOf(Buffer.from([255, 217]), offset);
    if (finish < 0) break;
    const t = start + frames.length / fps;
    if (t >= end) break;
    frames.push({
      timestamp_seconds: t,
      image_url:
        "data:image/jpeg;base64," +
        data.subarray(offset, finish + 2).toString("base64"),
    });
    offset = finish + 2;
  }
  if (!frames.length) throw new AppError("range");
  return frames;
}
