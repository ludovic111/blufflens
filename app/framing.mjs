// Restrict the reader to the active part of the take and keep head movement inside the crop.
// Coordinates are normalized, so no landmarks or source paths are sent with this hint.
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const quantile = (xs, q) =>
  xs.slice().sort((a, b) => a - b)[Math.round((xs.length - 1) * q)];
export function windowFor(rows, duration, w, h) {
  const valid = rows.filter((f) => f?.features);
  if (valid.length < 4 || valid.length < rows.length * 0.55) return null;
  // Ignore small landmark jitter on an otherwise still mouth.
  const movement = (index) => {
    const values = valid.map((p) => p.features[index]).filter(Number.isFinite);
    if (values.length < 4) return 0;
    return quantile(values, 0.96) - quantile(values, 0.04);
  };
  if (movement(0) < 0.025 && movement(1) < 0.045 && movement(2) < 0.035)
    return null;
  const scale = quantile(
    valid.map((p) => p.scale),
    0.5,
  );
  const xs = valid.map((p) => p.x),
    ys = valid.map((p) => p.y);
  const centerX = quantile(xs, 0.5),
    centerY = quantile(ys, 0.5) - 0.09 * scale;
  const width = Math.min(
    w,
    Math.max(
      1.66 * scale,
      2 *
        quantile(
          xs.map((x) => Math.abs(x - centerX)),
          0.96,
        ) +
        scale,
    ),
  );
  const height = Math.min(
    h,
    Math.max(
      1.2 * scale,
      2 *
        quantile(
          ys.map((y) => Math.abs(y - centerY)),
          0.96,
        ) +
        0.7 * scale,
    ),
  );
  // Use widely separated opening and closing thresholds to retain quieter consonants.
  const floor = quantile(
    valid.map((p) => p.features[0]),
    0.12,
  );
  const active = valid.filter((p) => p.features[0] > floor + 0.044);
  const trim = active.length >= 3 && active.at(-1).time - active[0].time > 0.24;
  const start = trim ? Math.max(0, active[0].time - 0.28) : 0;
  const end = trim ? Math.min(duration, active.at(-1).time + 0.32) : duration;
  return [
    start,
    end,
    clamp(centerX - width / 2, 0, w - width) / w,
    clamp(centerY - height / 2, 0, h - height) / h,
    width / w,
    height / h,
  ].map((n) => Number(n.toFixed(6)));
}
