import { api } from "./client.js";
import { inspect } from "./inspect.js";

function lowerThird(text, verdict) {
  const canvas = document.createElement("canvas");
  canvas.width = 1280;
  canvas.height = 720;
  const c = canvas.getContext("2d");
  const g = c.createLinearGradient(0, 330, 0, 720);
  g.addColorStop(0, "#00000000");
  g.addColorStop(1, "#050707cd");
  c.fillStyle = g;
  c.fillRect(0, 330, 1280, 390);
  c.font = "600 " + (verdict ? 78 : 50) + "px Geist, sans-serif";
  c.textAlign = "center";
  const lines = [""];
  for (const word of text.split(/\s+/)) {
    const next = (lines.at(-1) + " " + word).trim();
    if (lines.at(-1) && c.measureText(next).width > 1100) lines.push(word);
    else lines[lines.length - 1] = next;
  }
  const color = verdict === "bluff" ? "#ff7566" : verdict ? "#c5fc70" : "#fff";
  c.shadowColor = "#000";
  c.shadowBlur = 12;
  for (const [i, line] of lines.entries()) {
    const y = 625 - 62 * (lines.length - i - 1);
    const width = Math.min(1110, c.measureText(line).width) + 46;
    c.fillStyle = "#090c0ede";
    c.beginPath();
    c.roundRect(
      640 - width / 2,
      y - (verdict ? 79 : 51),
      width,
      verdict ? 104 : 68,
      14,
    );
    c.fill();
    c.fillStyle = color;
    c.fillText(line, 640, y, 1110);
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(Error("media"))),
      "image/png",
    ),
  );
}
export async function finishTake(
  row,
  muted,
  prefs,
  lang,
  signal,
  archive,
  onPhase,
  version = 0,
) {
  const t = (fr, en) => (lang === "fr" ? fr : en);
  const hints = await inspect(row.url, signal);
  if (!hints && prefs.voice === "chatgpt") throw Error("framing");
  signal.throwIfAborted();
  onPhase("analysis");
  const predict = async (role) => {
    const query = new URLSearchParams({
      mode: row.freeMix && role === "voice" ? "voice" : row.mode,
      role,
      lang,
      provider: prefs[role],
      model: prefs.model,
    });
    if (hints && role === "voice") query.set("framing", hints.join(","));
    return api("predict?" + query, muted, signal);
  };
  const [read, bet] = await Promise.allSettled([
    predict("voice"),
    row.mode === "duel" ? predict("bluff") : null,
  ]);
  if (read.status === "rejected") throw read.reason;
  signal.throwIfAborted();
  const voice = read.value.result,
    bluff = bet.value?.result;
  const unsure = /^[?.？\s]+$/.test(voice);
  const transcript = unsure
    ? t("Illisible", "Unclear")
    : row.mode === "duel" && !row.freeMix
      ? voice === "red"
        ? t("Ma carte est rouge", "My card is red")
        : t("Ma carte est noire", "My card is black")
      : voice;
  const label =
    bluff &&
    (bluff === "bluff"
      ? t("Pari · Bluff", "Bet · Bluff")
      : t("Pari · Vérité", "Bet · Truth"));
  const results = {
    voice: unsure ? "?" : voice,
    voiceSource: read.value.source,
    bluff,
    bluffSource: bet.value?.source,
    reveal: bluff ? 2 : 1,
  };
  onPhase("render");
  const data = new FormData();
  data.set("video", muted, "silent.mp4");
  data.set("text", unsure ? "" : transcript);
  data.set("lang", lang);
  if (hints && hints[1] - hints[0] > 0.6) {
    data.set("start", String(hints[0] === 0 ? 0 : hints[0] + 0.2));
    data.set("end", String(hints[1] - 0.2));
  }
  data.set("title", await lowerThird(transcript), "title.png");
  if (bluff) data.set("bet", await lowerThird(label, bluff), "bet.png");
  const { movie, timing } = await api("dub", data, signal);
  if (archive) {
    try {
      await archive.event({ type: "result", ...results });
      const name = version ? "final-" + version + ".mp4" : "final.mp4";
      await archive.part(name, 0, movie);
      await archive.finish(name);
      if (!unsure)
        await archive.event({
          type: "speech",
          text: transcript,
          start: timing.onset * 1000,
          end: timing.finish * 1000,
        });
      if (label)
        await archive.event({
          type: "bet",
          text: label,
          start: timing.length * 1000,
          end: (timing.length + 1.75) * 1000,
        });
    } catch {
      results.warning = "archive";
    }
  }
  if (bet.status === "rejected") results.warning = bet.reason.message;
  signal.throwIfAborted();
  return { ...results, final: URL.createObjectURL(movie) };
}
