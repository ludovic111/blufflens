import { percent } from "./profile.mjs";
import { film } from "./client.js";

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
    frame(c, video, overlay, flip());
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
    const bet = info.bet;
    if (info.guide) {
      const g = info.guide;
      c.fillStyle = "#070909df";
      c.beginPath();
      c.roundRect(46, 568, 514, 98, 15);
      c.fill();
      const color = g.step === 1 ? "#ff947a" : lime;
      label(
        c,
        g.step === 2 ? "OK" : "0" + (g.step + 1) + "/02",
        69,
        623,
        color,
      );
      c.fillStyle = "#fff";
      c.font = "620 32px Geist,sans-serif";
      c.fillText(g.text, 146, 626, 389);
      if (g.step < 2) {
        c.fillStyle = color;
        c.fillRect(65, 651, 476 * g.progress, 3);
      }
    }
    if (bet && now < info.betExpiry) {
      c.save();
      c.globalAlpha = Math.max(0, Math.min(1, (now - info.at) / 160));
      c.fillStyle = "#070909df";
      c.beginPath();
      c.roundRect(46, 576, 362, 94, 16);
      c.fill();
      label(c, "#" + String(bet.id).padStart(2, "0"), 67, 632, "#ccd1ca");
      c.fillStyle =
        bet.result === "truth"
          ? lime
          : bet.result === "bluff"
            ? "#ff816a"
            : "#d5dce1";
      c.font = "620 39px Geist,sans-serif";
      c.fillText(bet.text, 120, 636, 160);
      if (bet.confidence != null)
        label(
          c,
          percent(bet.confidence, (fr, en) => (info.lang === "fr" ? fr : en)),
          375,
          632,
          "#fff",
          "right",
        );
      if (bet.comparison) {
        const m = bet.comparison.samples[2];
        label(
          c,
          m.frames +
            (info.lang === "fr" ? " IMAGES" : " FRAMES") +
            "   /   " +
            m.ms +
            " MS   /   " +
            m.fps +
            " FPS",
          67,
          553,
          "#f8f9f8",
        );
      }
      c.restore();
    }
    if (info.reading?.levels) {
      label(
        c,
        info.reading.landmarks +
          " PTS  /  " +
          info.reading.channels +
          " " +
          (info.lang === "fr" ? "CANAUX" : "CHANNELS"),
        1234,
        616,
        lime,
        "right",
      );
      Object.values(info.reading.levels).forEach((val, i) => {
        c.fillStyle = "#ffffff44";
        c.fillRect(910 + i * 55, 645, 47, 5);
        c.fillStyle = lime;
        c.fillRect(910 + i * 55, 645, 47 * val, 5);
      });
    }
  }
  draw(performance.now());
  return async () => {
    cancelAnimationFrame(raf);
    const saved = await Promise.allSettled([main(), clean()]);
    output.getVideoTracks().forEach((t) => t.stop());
    if (saved.some((s) => s.status === "rejected")) throw Error("archive");
  };
}
