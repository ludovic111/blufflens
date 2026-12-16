// Compact, time-aligned local observations. Pose ratios use the outer eye
// corners as the unit and rotate with the eye line. No identity template.
export const channels = [
  "_neutral",
  "browDownLeft",
  "browDownRight",
  "browInnerUp",
  "browOuterUpLeft",
  "browOuterUpRight",
  "cheekPuff",
  "cheekSquintLeft",
  "cheekSquintRight",
  ...[
    "Blink",
    "LookDown",
    "LookIn",
    "LookOut",
    "LookUp",
    "Squint",
    "Wide",
  ].flatMap((k) => ["eye" + k + "Left", "eye" + k + "Right"]),
  "jawForward",
  "jawLeft",
  "jawOpen",
  "jawRight",
  "mouthClose",
  "mouthDimpleLeft",
  "mouthDimpleRight",
  "mouthFrownLeft",
  "mouthFrownRight",
  "mouthFunnel",
  "mouthLeft",
  "mouthLowerDownLeft",
  "mouthLowerDownRight",
  "mouthPressLeft",
  "mouthPressRight",
  "mouthPucker",
  "mouthRight",
  "mouthRollLower",
  "mouthRollUpper",
  "mouthShrugLower",
  "mouthShrugUpper",
  "mouthSmileLeft",
  "mouthSmileRight",
  "mouthStretchLeft",
  "mouthStretchRight",
  "mouthUpperUpLeft",
  "mouthUpperUpRight",
  "noseSneerLeft",
  "noseSneerRight",
];
export const geometric = [
  "rollDeg",
  "noseOffsetX",
  "noseOffsetY",
  "lidGapL",
  "lidGapR",
  "lipGap",
  "lipWidth",
  "cornerHeightDiff",
  "browGapL",
  "browGapR",
];
export const keys = [...channels, ...geometric];
export function vector(points, shapes, w, h) {
  const dx = (a, b) => (points[b].x - points[a].x) * w,
    dy = (a, b) => (points[b].y - points[a].y) * h;
  const x = dx(33, 263),
    y = dy(33, 263),
    d = x * x + y * y;
  const along = (a, b) => (dx(a, b) * x + dy(a, b) * y) / d,
    across = (a, b) => (dy(a, b) * x - dx(a, b) * y) / d;
  const scores = new Map((shapes || []).map((c) => [c.categoryName, c.score]));
  const unit = (n) =>
    Number.isFinite(n) ? Math.round(Math.max(-4, Math.min(4, n)) * 1000) : null;
  return [
    ...channels.map((k) => unit(scores.get(k))),
    Math.round((Math.atan2(y, x) * 1800) / Math.PI),
    ...[
      along(33, 1) - 0.5,
      across(33, 1),
      across(386, 374),
      across(159, 145),
      across(13, 14),
      along(61, 291),
      across(61, 291),
      across(334, 386),
      across(105, 159),
    ].map(unit),
  ];
}
export function trace(packets) {
  return packets.map((p) => [
    Math.round(p.time - packets[0].time),
    ...p.sample.vector,
  ]);
}

// Hold the prompt briefly before sampling so reading it is not the example.
export class Calibration {
  constructor() {
    this.refs = [];
    this.reset();
  }
  reset() {
    this.rows = [];
    this.since = null;
    this.last = null;
    this.progress = 0;
  }
  add(time, frame, sample) {
    if (this.refs.length === 2) return;
    if (!sample || !frame) {
      this.reset();
      return;
    }
    if (this.last != null && time - this.last > 450) this.reset();
    this.last = time;
    this.since ??= time;
    const elapsed = time - this.since;
    this.progress = Math.min(1, elapsed / 3000);
    if (elapsed < 850) return;
    this.rows.push({ time, frame, sample });
    if (
      elapsed < 3000 ||
      this.rows.length < 10 ||
      time - this.rows[0].time < 1800
    )
      return;
    this.refs.push(this.rows);
    this.reset();
  }
}
export const outcome = (result, t) =>
  result === "truth"
    ? t("Vérité", "Truth")
    : result === "bluff"
      ? "Bluff"
      : t("Indécis", "Undecided");
export const percent = (v, t) =>
  Number((100 * v).toFixed(1))
    .toString()
    .replace(".", t(",", ".")) + "%";
export function guidance(step, t) {
  return [
    t("Dis une vérité", "Tell the truth"),
    t("Invente un mensonge", "Tell a lie"),
    t("À toi de jouer", "Your turn"),
  ][step];
}
