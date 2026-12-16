import { api, film, wait } from "./client.js";

const lime = "#c5fc70";
function canvas() {
  const el = document.createElement("canvas");
  el.width = 1280;
  el.height = 720;
  return el;
}
function frame(c, video, overlay, flip) {
  const w = video.videoWidth,
    h = video.videoHeight;
  if (!w || !h || video.readyState < 2) return;
  const k = Math.max(1280 / w, 720 / h);
  c.save();
  c.translate(640, 360);
  c.scale(flip ? -1 : 1, 1);
  c.drawImage(video, (-w * k) / 2, (-h * k) / 2, w * k, h * k);
  if (overlay?.width)
    c.drawImage(overlay, (-w * k) / 2, (-h * k) / 2, w * k, h * k);
  c.restore();
}
function label(c, text, x, y, color = "#e9eaea", align = "left") {
  c.font = "500 17px Mono,monospace";
  c.fillStyle = color;
  c.textAlign = align;
  c.fillText(text, x, y, 950);
}
function shade(c) {
  const g = c.createLinearGradient(0, 0, 0, 720);
  g.addColorStop(0, "#050808b0");
  g.addColorStop(0.25, "#05080800");
  g.addColorStop(0.52, "#05080800");
  g.addColorStop(1, "#050808ed");
  c.fillStyle = g;
  c.fillRect(0, 0, 1280, 720);
}
function subtitle(c, text, highlight, progress = 1) {
  const size = Math.max(28, Math.min(76, 1450 / Math.max(1, text.length)));
  c.save();
  c.translate(640, 588 + 20 * Math.pow(1 - progress, 3));
  c.globalAlpha = progress;
  c.textAlign = "center";
  c.font = "600 " + size + "px Geist, sans-serif";
  c.fillStyle = highlight;
  c.shadowColor = "#000d";
  c.shadowBlur = 22;
  const words = text.split(/\s+/);
  const lines = [""];
  for (const word of words) {
    const line = lines.at(-1) + " " + word;
    if (lines.at(-1) && c.measureText(line).width > 1080) lines.push(word);
    else lines[lines.length - 1] = line.trim();
  }
  for (const [i, line] of lines.entries())
    c.fillText(line, 0, (i - lines.length + 1) * size * 1.1, 1110);
  c.restore();
}
function ribbon(c, levels, color) {
  c.fillStyle = color;
  const points = levels.slice(-76);
  for (let i = 0; i < 76; i++) {
    const h =
      3 + Math.min(32, Math.round((points[i - 76 + points.length] || 0) * 145));
    c.fillRect(339 + 8 * i, 648 - h / 2, 4, h);
  }
}

export class VoiceTrack {
  constructor(native, lang, fallback) {
    this.native = native;
    this.lang = lang;
    this.fallback = fallback;
    this.context = new AudioContext({ latencyHint: "interactive" });
    this.context.resume().catch(() => {});
    this.dest = this.context.createMediaStreamDestination();
    this.inputs = new Set();
    this.until = 0;
  }
  async buffer(text, signal) {
    if (!this.native) return null;
    const wav = await api(
      "speech",
      JSON.stringify({ text, lang: this.lang }),
      signal,
    );
    const sound = await this.context.decodeAudioData(await wav.arrayBuffer());
    // Trim the leading digital silence from system voices.
    const channel = sound.getChannelData(0);
    let offset = 0;
    while (offset < channel.length - 1 && Math.abs(channel[offset]) < 0.009)
      offset++;
    return { sound, offset: Math.max(0, offset / sound.sampleRate - 0.012) };
  }
  play(text, clip, onstart) {
    if (!clip) {
      this.fallback(text, onstart);
      return 0;
    }
    const a = this.context;
    if (a.state === "closed") return 0;
    const src = a.createBufferSource();
    this.inputs.add(src);
    src.buffer = clip.sound;
    src.connect(a.destination);
    src.connect(this.dest);
    const start = Math.max(this.until, a.currentTime);
    const delay = (start - a.currentTime) * 1000;
    const length = 1000 * (clip.sound.duration - clip.offset);
    this.until = start + length / 1000;
    src.start(start, clip.offset);
    const timer = setTimeout(
      () => {
        if (!this.dead) onstart(performance.now(), length);
      },
      delay + (a.outputLatency || 0) * 1000,
    );
    src.onended = () => {
      clearTimeout(timer);
      this.inputs.delete(src);
    };
    return delay + length;
  }
  close() {
    this.dead = true;
    for (const src of this.inputs) src.stop();
    this.inputs.clear();
    this.dest.stream.getTracks().forEach((t) => t.stop());
    this.context.close().catch(() => {});
  }
}

export function liveFilm(archive, stream, view, info, flip, fail) {
  const screen = canvas(),
    c = screen.getContext("2d", { alpha: false });
  if (stream.getVideoTracks()[0].getSettings().width <= 640) {
    screen.width = 640;
    screen.height = 360;
    c.scale(0.5, 0.5);
  }
  const output = screen.captureStream(screen.width === 640 ? 18 : 30);

  const raw = new MediaStream(stream.getVideoTracks());
  const main = film(archive, "live", output, fail);
  let clean;
  try {
    clean = film(archive, "camera", raw, fail);
  } catch (e) {
    main().catch(fail);
    output.getVideoTracks().forEach((t) => t.stop());
    throw e;
  }
  let raf,
    prev = 0;
  function draw(now) {
    raf = requestAnimationFrame(draw);
    if (now - prev < (screen.width === 640 ? 52 : 30)) return;
    prev = now;
    const { video, overlay } = view;
    if (!video) return;
    frame(c, video, overlay, flip);
    shade(c);
    label(c, "BLUFFLENS    /    " + info.title, 46, 57, lime);
    label(
      c,
      new Date(now - info.start).toISOString().slice(11, 22),
      1234,
      57,
      "#fafafa",
      "right",
    );
    if (now < info.expires)
      subtitle(
        c,
        (info.mode === "voice" ? "" : "#" + info.captionId + " ") +
          info.caption,
        "#fff",
        Math.min(1, (now - info.at) / 160),
      );
    if (info.bet && now < info.betExpiry) {
      const bet = info.bet;
      c.save();
      c.fillStyle = "#070909e8";
      c.beginPath();
      c.roundRect(42, 91, 228, 67, 12);
      c.fill();
      label(c, "#" + bet.id, 60, 133, "#ccd1ca");
      c.fillStyle = bet.result === "truth" ? lime : "#ff7665";
      c.font = "600 31px Geist,sans-serif";
      c.fillText(bet.text, 116, 136, 137);
      c.restore();
    }
    ribbon(c, info.levels, lime);
  }
  draw(performance.now());
  return async () => {
    cancelAnimationFrame(raf);
    const saved = await Promise.allSettled([main(), clean()]);
    output.getVideoTracks().forEach((t) => t.stop());
    if (saved.some((s) => s.status === "rejected")) throw Error("archive");
  };
}

export async function revealFilm({
  screen,
  row,
  text,
  spoken,
  bluff,
  lang,
  track,
  archive,
  file,
  signal,
  onFail,
}) {
  const clip = document.createElement("video");
  clip.muted = true;
  clip.playsInline = true;
  clip.src = row.url;
  const play = clip.play().catch(() => {});
  const sound = spoken
    ? track.buffer(spoken, signal).catch(() => {
        onFail(Error("voice"));
        return null;
      })
    : null;
  const c = screen.getContext("2d", { alpha: false });
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const accent = bluff && row.bluff === "bluff" ? "#ff765e" : lime;
  const title =
    lang === "fr"
      ? bluff
        ? "PARI DE L’IA"
        : "LECTURE LABIALE"
      : bluff
        ? "AI GUESS"
        : "LIP READING";
  let stopped,
    stream,
    broken = null;
  try {
    await Promise.race([play, wait(1400)]);
    if (signal.aborted) return;
    clip.currentTime = 0;
    if (archive) {
      stream = screen.captureStream(30);
      if (track.native && spoken)
        stream.addTrack(track.dest.stream.getAudioTracks()[0]);
      stopped = film(archive, file, stream, (e) => {
        broken = e;
        onFail(e);
      });
    }
    const start = performance.now();
    const scan = reduced
      ? 0
      : Math.max(920, Math.min(3000, clip.duration * 1000 || 1100));
    let stamp = Infinity,
      end = Infinity;
    let revealing = false;
    const timeline = [];
    const unveil = async () => {
      const audio = await sound;
      if (signal.aborted) return;
      stamp = performance.now();
      end =
        stamp +
        Math.max(
          1780,
          (spoken ? track.play(spoken, audio, () => {}) : 0) + 330,
        );
    };
    while (!signal.aborted && !broken && performance.now() < end) {
      const now = performance.now(),
        dt = now - start;
      frame(c, clip, null, false);
      shade(c);
      if (dt >= scan && !revealing) {
        revealing = true;
        void unveil().catch((e) => {
          broken = e;
        });
      }
      const resolved = now >= stamp;
      const f = reduced ? 1 : Math.min(1, Math.max(0, (now - stamp) / 355));
      const scanY =
        68 +
        560 *
          (0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, dt / Math.max(1, scan))));
      c.fillStyle = resolved ? "#0306083d" : "#06101235";
      c.fillRect(0, 0, 1280, 720);
      c.strokeStyle = resolved ? accent : "#ffffff50";
      c.lineWidth = 2;
      for (const x of [48, 1232])
        for (const y of [88, 640]) {
          c.beginPath();
          c.moveTo(x, y + (y === 88 ? 18 : -18));
          c.lineTo(x, y);
          c.lineTo(x + (x === 48 ? 18 : -18), y);
          c.stroke();
        }
      label(c, "BLUFFLENS   /   " + title, 49, 58, resolved ? accent : "#fff");
      label(
        c,
        "#" + String(row.number).padStart(2, "0"),
        1232,
        58,
        "#fafafa",
        "right",
      );
      if (!resolved && !reduced) {
        const g = c.createLinearGradient(0, scanY - 140, 0, scanY);
        g.addColorStop(0, "#c5fc7000");
        g.addColorStop(1, "#c5fc703a");
        c.fillStyle = g;
        c.fillRect(49, scanY - 140, 1182, 140);
        c.fillStyle = lime;
        c.fillRect(49, scanY, 1182, 2);
        for (let i = 0; i < 68; i++)
          c.fillRect(58 + 17.3 * i, scanY + 4, i % 4 ? 1 : 2, i % 4 ? 3 : 7);
        label(
          c,
          lang === "fr" ? "RELECTURE  /  SON COUPÉ" : "REPLAY  /  SOUND OFF",
          640,
          628,
          lime,
          "center",
        );
      }
      if (resolved) {
        subtitle(c, text, bluff ? accent : "#fff", 1 - Math.pow(1 - f, 4));
        timeline.push(reduced ? 0 : 0.13 * Math.sin((now - stamp) / 53) ** 2);
        ribbon(c, timeline, accent);
      }
      await new Promise((r) => setTimeout(r, 25));
    }
    if (broken) throw broken;
  } finally {
    clip.pause();
    clip.removeAttribute("src");
    clip.load();
    try {
      if (stopped) await stopped();
    } finally {
      stream?.getVideoTracks().forEach((t) => t.stop());
    }
  }
}
