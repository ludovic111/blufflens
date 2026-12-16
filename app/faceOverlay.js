import { names } from "./face.mjs";
const contours = [
  ["brows", [70, 63, 105, 66, 107]],
  ["brows", [336, 296, 334, 293, 300]],
  ["eyes", [33, 160, 158, 133, 153, 144, 33]],
  ["eyes", [263, 387, 385, 362, 380, 373, 263]],
  ["cheeks", [168, 6, 197, 195, 5, 4, 1]],
  ["cheeks", [98, 2, 327]],
  [
    "lips",
    [
      61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17,
      84, 181, 91, 146, 61,
    ],
  ],
  [
    "jaw",
    [
      234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379,
      365, 397, 288, 361, 323, 454,
    ],
  ],
];
const anchors = [
  ["brows", 105, -1],
  ["eyes", 263, 1],
  ["cheeks", 205, -1],
  ["jaw", 365, 1],
];
export function faceOverlay(
  ctx,
  points,
  edges,
  reading,
  flip,
  lang,
  now,
  reduced,
) {
  const { width: w, height: h } = ctx.canvas;
  ctx.clearRect(0, 0, w, h);
  if (!reading || !points?.[454]) return;
  const X = (i) => points[i].x * w,
    Y = (i) => points[i].y * h;
  const left = Math.min(X(234), X(454)),
    right = Math.max(X(234), X(454));
  const top = Y(10),
    bottom = Y(152),
    faceWidth = right - left;
  const u = Math.max(0.5, w / 1280),
    activity = reading.levels;
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  // Render the tracked topology rather than the static model shown on the welcome screen.
  ctx.beginPath();
  for (const { start: a, end: b } of edges || []) {
    if (!points[a] || !points[b]) continue;
    ctx.moveTo(X(a), Y(a));
    ctx.lineTo(X(b), Y(b));
  }
  ctx.strokeStyle = "rgba(220,255,234,.21)";
  ctx.lineWidth = 0.75 * u;
  ctx.stroke();
  const scan = top + (bottom - top) * ((now % 3200) / 3200);
  for (let i = 0; i < points.length; i++) {
    const hot = !reduced && Math.abs(Y(i) - scan) < 11 * u;
    ctx.fillStyle = hot ? "#d3ff94" : "#ecfff596";
    const r = (hot ? 2.8 : 1.5) * u;
    ctx.fillRect(X(i) - r / 2, Y(i) - r / 2, r, r);
  }
  for (const [key, ids] of contours) {
    const v = activity?.[key] || 0;
    ctx.strokeStyle = "rgba(195,255,116," + (0.51 + 0.46 * v) + ")";
    ctx.lineWidth = (1.25 + 1.65 * v) * u;
    ctx.beginPath();
    ids.forEach((id, i) => ctx[i ? "lineTo" : "moveTo"](X(id), Y(id)));
    ctx.stroke();
  }
  if (faceWidth > 60 * u) {
    const margin = 16 * u;
    ctx.lineWidth = 2 * u;
    ctx.strokeStyle = "#ceff81";
    for (const a of [-1, 1])
      for (const b of [-1, 1]) {
        const x = a < 0 ? left - margin : right + margin,
          y = b < 0 ? top - margin : bottom + margin;
        ctx.beginPath();
        ctx.moveTo(x - a * 15 * u, y);
        ctx.lineTo(x, y);
        ctx.lineTo(x, y - b * 15 * u);
        ctx.stroke();
      }
    if (activity)
      for (const [key, id, side] of anchors) {
        const x = X(id),
          y = Y(id),
          target = (side < 0 ? left : right) + side * 65 * u;
        const dy = (key === "brows" ? -32 : key === "eyes" ? -14 : 20) * u;
        const ty = y + dy,
          score = activity[key];
        if (
          target + side * 155 * u < 12 * u ||
          target + side * 155 * u > w - 12 * u ||
          ty < 75 * u ||
          ty > h - 76 * u
        )
          continue;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(target - side * 28 * u, ty);
        ctx.lineTo(target, ty);
        ctx.lineWidth = 1 * u;
        ctx.strokeStyle = "#e4ffbea8";
        ctx.stroke();
        ctx.fillStyle = "#ceff81";
        ctx.beginPath();
        ctx.arc(x, y, (2.4 + score * 2) * u, 0, 2 * Math.PI);
        ctx.fill();
        ctx.save();
        ctx.translate(target, ty);
        ctx.scale(flip ? -u : u, u);
        const text = names[key][lang === "fr" ? 0 : 1].toUpperCase();
        ctx.font = "500 12px Mono, monospace";
        const width = ctx.measureText(text).width + 62;
        const ax = side * (flip ? -1 : 1) > 0 ? 0 : -width;
        ctx.fillStyle = "rgba(6,12,13,.80)";
        ctx.beginPath();
        ctx.roundRect(ax, -14, width, 28, 5);
        ctx.fill();
        ctx.fillStyle = "#f7fcf3";
        ctx.fillText(text, ax + 10, 4);
        ctx.fillStyle = "#c5fc70";
        ctx.textAlign = "right";
        ctx.fillText(Math.round(100 * score) + "", ax + width - 9, 4);
        ctx.restore();
      }
  }
  ctx.restore();
}
