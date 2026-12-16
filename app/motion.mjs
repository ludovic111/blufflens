export function faceCrop(video, points) {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 176;
  const w = video.videoWidth,
    h = video.videoHeight;
  const cx = ((points[234].x + points[454].x) * w) / 2,
    cy = ((points[10].y + points[152].y) * h) / 2;
  const side = Math.min(
    w,
    h,
    Math.max(h * 0.35, Math.abs(points[152].y - points[10].y) * h * 1.31),
  );
  tile
    .getContext("2d")
    .drawImage(
      video,
      Math.max(0, Math.min(w - side, cx - side / 2)),
      Math.max(0, Math.min(h - side, cy - side / 2)),
      side,
      side,
      0,
      0,
      176,
      176,
    );
  return tile;
}
export function mosaic(frames) {
  const panel = document.createElement("canvas");
  panel.width = panel.height = 704;
  const c = panel.getContext("2d");
  for (let i = 0; i < 16; i++) {
    const index = Math.round((i * (frames.length - 1)) / 15);
    c.drawImage(frames[index].frame, 176 * (i % 4), 176 * Math.floor(i / 4));
  }
  return new Promise((resolve, reject) =>
    panel.toBlob(
      (b) => (b ? resolve(b) : reject(Error("media"))),
      "image/jpeg",
      0.86,
    ),
  );
}

// One chronological row per example, then a fresh unseen target row.
export function comparison(rows) {
  const panel = document.createElement("canvas");
  panel.width = 176 * 8;
  panel.height = 176 * 3;
  const c = panel.getContext("2d");
  rows.forEach((frames, row) => {
    const span = frames.at(-1).time - frames[0].time;
    for (let i = 0; i < 8; i++) {
      const time = frames[0].time + (span * i) / 7;
      const nearest = frames.reduce((a, b) =>
        Math.abs(b.time - time) < Math.abs(a.time - time) ? b : a,
      );
      c.drawImage(nearest.frame, 176 * i, 176 * row);
    }
  });
  return new Promise((resolve, reject) =>
    panel.toBlob(
      (b) => (b ? resolve(b) : reject(Error("media"))),
      "image/jpeg",
      0.9,
    ),
  );
}
