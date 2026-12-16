// Sparse, shaded samples on the canonical MediaPipe mesh. This is only an idle illustration.
export async function portrait(canvas, alive) {
  const { v, f } = await (await fetch("/mesh.json")).json();
  const ctx = canvas.getContext("2d");
  let seed = 67;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const points = [];
  for (const [a, b, c] of f) {
    const A = v[a],
      B = v[b],
      C = v[c];
    const [x, y, z] = B.map((n, i) => n - A[i]),
      [u, w, t] = C.map((n, i) => n - A[i]);
    const nx = y * t - z * w,
      ny = z * u - x * t,
      nz = x * w - y * u;
    const norm = Math.hypot(nx, ny, nz);
    for (let i = 0; i < norm * 80; i++) {
      let r = rand(),
        s = rand();
      if (r + s > 1) {
        r = 1 - r;
        s = 1 - s;
      }
      const p = A.map((n, j) => n * (1 - r - s) + B[j] * r + C[j] * s);
      points.push([...p, nx / norm, ny / norm, nz / norm, rand()]);
    }
  }
  const paint = (angle) => {
    if (!alive()) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const ca = Math.cos(angle),
      sa = Math.sin(angle);
    let cx = canvas.width / 2,
      cy = canvas.height / 2,
      scale = canvas.height / 22;
    ctx.fillStyle = "#e6efef";
    for (const [x, y, z, nx, ny, nz, strength] of points) {
      const depth = nz * ca - nx * sa;
      if (depth < 0.03) continue;
      const px = cx + (x * ca + (z - 3) * sa) * scale,
        py = cy - (y + 0.5) * scale;
      const l = Math.min(
        1,
        0.29 + (0.51 * ny + 0.67 * nz - 0.49 * nx) + 0.3 * (1 - depth),
      );
      const dot = (0.014 + 0.036 * strength) * scale;
      ctx.globalAlpha = Math.max(0.024, l * l * (0.22 + 0.67 * strength));
      ctx.fillRect(px, py, dot, dot);
    }
    ctx.globalAlpha = 1;
    // A second pass draws subtle contours over the surface.
    const proj = ([x, y, z]) => [
      cx + (x * ca + (z - 3) * sa) * scale,
      cy - (y + 0.5) * scale,
    ];
    ctx.lineWidth = 1;
    ctx.strokeStyle = "#cadedb";
    ctx.globalAlpha = 0.12;
    ctx.beginPath();
    for (const [a, b, c] of f) {
      ctx.moveTo(...proj(v[a]));
      ctx.lineTo(...proj(v[b]));
      ctx.lineTo(...proj(v[c]));
    }
    ctx.stroke();
    const features = [
      [70, 63, 105, 66, 107],
      [300, 293, 334, 296, 336],
      [33, 160, 158, 133, 153, 144, 33],
      [263, 387, 385, 362, 380, 373, 263],
      [168, 6, 197, 195, 5, 4, 1],
      [98, 2, 327],
      [
        61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17,
        84, 181, 91, 146, 61,
      ],
      [78, 82, 13, 312, 308, 317, 14, 87, 78],
    ];
    for (const [i, ids] of features.entries()) {
      ctx.strokeStyle = i < 4 ? "#c5fc70" : "#d0e6de";
      ctx.globalAlpha = i < 4 ? 0.86 : 0.55;
      ctx.lineWidth = i < 4 ? 2.6 : 1.6;
      ctx.beginPath();
      ids.forEach((id, j) => ctx[j ? "lineTo" : "moveTo"](...proj(v[id])));
      ctx.stroke();
      for (const id of ids) {
        const [x, y] = proj(v[id]);
        ctx.fillStyle = ctx.strokeStyle;
        ctx.beginPath();
        ctx.arc(x, y, i < 4 ? 4.5 : 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    return {
      x: cx + 3 * sa * scale,
      y: cy + 3.7 * scale,
      w: 6.3 * scale,
      h: 3.45 * scale,
    };
  };
  return paint;
}
export function mark(c, { x, y, w, h }, light = true) {
  const s = Math.max(1, c.canvas.width / 1000);
  c.save();
  c.translate(x, y);
  c.lineWidth = 1.8 * s;
  c.strokeStyle = light ? "#c5fc70" : "#f4f6ed";
  for (const a of [1, -1])
    for (const b of [1, -1]) {
      c.beginPath();
      c.moveTo((a * w) / 2, b * (h / 2 - 28 * s));
      c.lineTo((a * w) / 2, (b * h) / 2);
      c.lineTo(a * (w / 2 - 28 * s), (b * h) / 2);
      c.stroke();
    }
  c.restore();
}
export let edges = [];
export async function tracking() {
  const { FaceLandmarker, FilesetResolver } =
    await import("@mediapipe/tasks-vision");
  edges = FaceLandmarker.FACE_LANDMARKS_TESSELATION;
  const vision = await FilesetResolver.forVisionTasks("/wasm");
  return FaceLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: "/face_landmarker.task", delegate: "CPU" },
    runningMode: "VIDEO",
    numFaces: 1,
    outputFaceBlendshapes: true,
  });
}
