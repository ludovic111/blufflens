import { keys, channels } from "../app/profile.mjs";
import { AppError } from "./media.mjs";

// The browser may only submit finite measurements in a fixed schema.
// All prompt wording and channel names are controlled by the server.
export function unpack(data) {
  let obj;
  try {
    obj = JSON.parse(data.toString());
  } catch {
    throw new AppError("format");
  }
  const { image, traces } = obj || {};
  if (
    typeof image !== "string" ||
    image.length > 683000 ||
    !Array.isArray(traces) ||
    traces.length !== 3
  )
    throw new AppError("format");
  for (const rows of traces) {
    if (!Array.isArray(rows) || rows.length < 7 || rows.length > 100)
      throw new AppError("format");
    for (const [i, r] of rows.entries()) {
      if (
        !Array.isArray(r) ||
        r.length !== keys.length + 1 ||
        !Number.isInteger(r[0]) ||
        r[0] > 3000 ||
        (i === 0
          ? r[0] !== 0
          : r[0] <= rows[i - 1][0] || r[0] - rows[i - 1][0] > 550) ||
        r
          .slice(1)
          .some(
            (v, j) =>
              v !== null &&
              (!Number.isInteger(v) ||
                (j < channels.length ? v < 0 || v > 1000 : Math.abs(v) > 4000)),
          )
      )
        throw new AppError("format");
    }
    if (rows.at(-1)[0] < 1600) throw new AppError("format");
  }
  return { image: Buffer.from(image, "base64"), traces };
}
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const groups = {
  brows: /^(brow)/,
  eyes: /^(eye(Blink|Wide|Squint)|lidGap)/,
  gaze: /^eyeLook/,
  cheeks: /^(cheek|noseSneer)/,
  smile: /^(mouth(Smile|Dimple|Frown|Stretch)|cornerHeight)/,
  lips: /^(mouth(?!Smile|Dimple|Frown|Stretch)|lip)/,
  jaw: /^jaw/,
  head: /^(rollDeg|noseOffset)/,
};
function profile(rows) {
  const values = {};
  for (const [i, k] of keys.entries()) {
    const numbers = rows.map((r) => r[i + 1]);
    if (numbers.includes(null)) continue;
    const avg = mean(numbers),
      sd = Math.sqrt(mean(numbers.map((n) => (n - avg) ** 2)));
    const peak = Math.max(...numbers),
      floor = Math.min(...numbers);
    values[k] = [
      Math.round(avg),
      Math.round(sd),
      floor,
      peak,
      rows[numbers.indexOf(peak)][0],
      numbers.at(-1) - numbers[0],
    ];
  }
  const blinks = [];
  let start;
  const left = keys.indexOf("eyeBlinkLeft") + 1,
    right = keys.indexOf("eyeBlinkRight") + 1;
  for (const row of rows) {
    if (row[left] == null || row[right] == null) continue;
    const closed = (row[left] + row[right]) / 2;
    if (start == null && closed >= 520) start = row[0];
    if (start != null && closed < 280) {
      if (row[0] - start < 700) blinks.push([start, row[0] - start]);
      start = null;
    }
  }
  const ms = rows.at(-1)[0];
  return {
    values,
    blinks,
    ms,
    frames: rows.length,
    fps: Math.round((10000 * (rows.length - 1)) / ms) / 10,
  };
}

// Distances describe visible similarity only. Give each region one voice
// regardless of how many coefficients MediaPipe happens to expose for it.
export function compare(traces) {
  const samples = traces.map(profile);
  const common = keys.filter((k) => samples.every((p) => p.values[k]));
  const distance = (a, b) =>
    Math.hypot(a[0] - b[0], a[1] - b[1], (a[2] - b[2]) / 2, (a[3] - b[3]) / 2);
  const regions = [];
  for (const [name, regex] of Object.entries(groups)) {
    const cols = common.filter((k) => regex.test(k));
    if (!cols.length) continue;
    const gap = (i, j) =>
      Math.round(
        Math.sqrt(
          mean(
            cols.map((k) => {
              const d = distance(samples[i].values[k], samples[j].values[k]);
              return d * d;
            }),
          ),
        ),
      );
    regions.push({ name, apart: gap(0, 1), a: gap(0, 2), b: gap(1, 2) });
  }
  const separated = regions.some((r) => r.apart >= 15);
  const meta = samples.map(({ ms, frames, fps, blinks }) => ({
    ms,
    frames,
    fps,
    blinks,
  }));
  const relevant = common
    .filter((k) => k !== "_neutral")
    .sort((k, l) => {
      const activity = (key) =>
        Math.max(...samples.map((s) => s.values[key][3] - s.values[key][2]));
      return activity(l) - activity(k);
    });
  const lines = [
    "Same consenting player. Rows A, B are reference performances. Row X is the new performance. Each row shows 8 timed face crops in chronological order. Compare movement only. Do not infer identity, intentions, emotions, speech or facts.",
    "Tracker estimates. Times in milliseconds. Blinks are [start,duration]. Coefficients in thousandths, rollDeg in tenths of a degree, geometry in thousandths of outer eye span. An absent channel is unavailable.",
    ...meta.map((m, i) => "ABX"[i] + ": " + JSON.stringify(m)),
    "Channel | A | B | X. Each cell: mean, standard deviation, minimum, maximum, peak time ms, end minus start.",
    ...common.map(
      (k) => k + " | " + samples.map((s) => s.values[k].join(",")).join(" | "),
    ),
    "Time series for the most dynamic signals in X. Each row gives values at the same timestamps.",
    "ms " + traces[2].map((r) => r[0]).join(" "),
    ...relevant
      .slice(0, 8)
      .map(
        (k) => k + " " + traces[2].map((r) => r[keys.indexOf(k) + 1]).join(" "),
      ),
    "RMS differences per region using mean, SD and half-weight extrema. Smaller is closer. Discount regions where A and B barely differ and single-frame outliers. Use the face crops to check the measurements.",
    "region | A vs B | X vs A | X vs B",
    ...regions.map((r) => [r.name, r.apart, r.a, r.b].join(" | ")),
  ];
  return {
    text: lines.join("\n"),
    report: {
      samples: meta,
      channels: common.filter((k) => channels.includes(k)).length,
      geometry: common.filter((k) => !channels.includes(k)).length,
      regions,
      separated,
    },
  };
}

export const matchQuestion = {
  type: "choice",
  instructions:
    "Which reference is the closer visual match to X? Compare the measured facial movement profiles, temporal changes and frames of the same person. Weigh multiple distinct regions. Use the smaller X distances for separating features. Do not transcribe or interpret speech.",
  criteria: {
    a: "X is closer to reference A (top row).",
    b: "X is closer to reference B (middle row).",
  },
};
