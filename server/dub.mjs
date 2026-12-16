import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { run, AppError, checkMuted, withClip } from "./media.mjs";

const rate = 24000;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
// Remove padded silence from a mono signed 16-bit recording, retaining plosives.
export function trimVoice(pcm) {
  let i = 0,
    j = pcm.length - 2;
  while (i < j && Math.abs(pcm.readInt16LE(i)) < 210) i += 2;
  while (j > i && Math.abs(pcm.readInt16LE(j)) < 210) j -= 2;
  if (j - i < rate * 0.04) throw new AppError("voice");
  return pcm.subarray(Math.max(0, i - 480), Math.min(pcm.length, j + 1200));
}
export function timing(duration, start, end, voice) {
  if (
    ![duration, start, end, voice].every(Number.isFinite) ||
    start < 0 ||
    end <= start ||
    start >= duration ||
    end > duration + 0.1
  )
    throw new AppError("media");
  const span = Math.max(0.24, end - start);
  const ratio = voice ? voice / span : 1;
  // Keep the voice intelligible. For a large mismatch, retime the picture a little as well.
  const stretch = clamp(ratio / clamp(ratio, 0.84, 1.22), 0.8, 1.32);
  const tempo = clamp(ratio / stretch, 0.5, 2);
  const onset = start * stretch;
  const finish = onset + (voice ? voice / tempo : span);
  const length = Math.max(duration * stretch, finish + 0.25);
  return { onset, finish, length, tempo, stretch };
}
async function image(file, path) {
  if (!file || file.size > 1800000) throw new AppError("media");
  const data = Buffer.from(await file.arrayBuffer());
  if (
    data.length < 32 ||
    data.toString("hex", 0, 8) !== "89504e470d0a1a0a" ||
    data.readUInt32BE(16) !== 1280 ||
    data.readUInt32BE(20) !== 720
  )
    throw new AppError("media");
  await writeFile(path, data, { mode: 0o600 });
}
export async function dub(form, speech, signal) {
  const video = form.get("video"),
    text = form.get("text"),
    lang = form.get("lang") === "fr" ? "fr" : "en";
  if (!video?.size || typeof text !== "string" || text.length > 380)
    throw new AppError("format");
  const data = Buffer.from(await video.arrayBuffer());
  return withClip(data, signal, async (clip) => {
    checkMuted(clip);
    const { dir, file, duration, common } = clip;
    const path = (name) => join(dir, name);
    const hasBet = !!form.get("bet");
    await image(form.get("title"), path("title.png"));
    if (hasBet) await image(form.get("bet"), path("bet.png"));
    let pcm;
    if (text.trim()) {
      const wave = await speech.speak(text, lang, signal);
      await writeFile(path("voice.wav"), wave, { mode: 0o600 });
      pcm = trimVoice(
        await run(
          "ffmpeg",
          [
            "-v",
            "error",
            "-nostdin",
            "-i",
            path("voice.wav"),
            "-f",
            "s16le",
            "-ar",
            String(rate),
            "-ac",
            "1",
            "pipe:1",
          ],
          signal,
          4000000,
        ),
      );
    } else pcm = Buffer.alloc(rate * 2);
    await writeFile(path("pcm.raw"), pcm, { mode: 0o600 });
    const t = timing(
      duration,
      Number(form.get("start") || 0),
      Number(form.get("end") || duration),
      text ? pcm.length / (rate * 2) : 0,
    );
    const { onset, finish, stretch, tempo, length } = t;
    const lengthOut = length + (hasBet ? 1.75 : 0);
    const picture = (src) => [
      "-f",
      "image2",
      "-loop",
      "1",
      "-framerate",
      "25",
      "-i",
      path(src),
    ];
    const graph = [
      "[0:v]setpts=(PTS-STARTPTS)*" +
        stretch +
        ",fps=25,scale=1280:720:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1,pad=1280:720:(ow-iw)/2:(oh-ih)/2,tpad=stop_mode=clone:stop_duration=" +
        (lengthOut + 1) +
        ",trim=duration=" +
        lengthOut +
        "[v]",
      "[1:a]atempo=" +
        tempo +
        ",adelay=" +
        Math.round(onset * 1000) +
        ":all=1,apad,atrim=duration=" +
        lengthOut +
        "[a]",
      "[2:v]format=rgba,fade=t=in:st=" +
        Math.max(0, onset - 0.08) +
        ":d=0.12:alpha=1,fade=t=out:st=" +
        (finish + 0.11) +
        ":d=0.14:alpha=1[cap]",
      "[v][cap]overlay=shortest=1" + (hasBet ? "[captioned]" : "[out]"),
      ...(hasBet
        ? [
            "[3:v]format=rgba,fade=t=in:st=" + length + ":d=0.18:alpha=1[bet]",
            "[captioned][bet]overlay=shortest=1[out]",
          ]
        : []),
    ].join(";");
    await run(
      "ffmpeg",
      [
        ...common,
        "-nostdin",
        "-threads",
        "2",
        "-i",
        file,
        "-f",
        "s16le",
        "-ar",
        String(rate),
        "-ac",
        "1",
        "-i",
        path("pcm.raw"),
        ...picture("title.png"),
        ...(hasBet ? picture("bet.png") : []),
        "-filter_complex_threads",
        "2",
        "-filter_complex",
        graph,
        "-map",
        "[out]",
        "-map",
        "[a]",
        "-t",
        String(lengthOut),
        "-c:v",
        "libx264",
        "-threads",
        "2",
        "-pix_fmt",
        "yuv420p",
        "-preset",
        "veryfast",
        "-crf",
        "18",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-map_metadata",
        "-1",
        "-movflags",
        "+faststart",
        path("final.mp4"),
      ],
      signal,
      20000,
      90000,
    );
    return { movie: await readFile(path("final.mp4")), timing: t };
  });
}
