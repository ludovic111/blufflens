import { vector } from "./profile.mjs";
// Blendshape coefficients are estimates of visible movement, not measurements of muscle force.
export const regions = ["brows", "eyes", "cheeks", "smile", "lips", "jaw"];
export const names = {
  brows: ["Sourcils", "Brows"],
  eyes: ["Paupières", "Eyelids"],
  cheeks: ["Joues et nez", "Cheeks & nose"],
  smile: ["Commissures", "Lip corners"],
  lips: ["Lèvres", "Lips"],
  jaw: ["Mâchoire", "Jaw"],
  head: ["Inclinaison", "Head tilt"],
  steady: ["Peu de mouvement", "Little change"],
};
export const cueLabels = {
  brows: ["Mouvement des sourcils", "Brow movement"],
  eyes: ["Variation des paupières", "Eyelid movement"],
  cheeks: ["Joues ou nez en mouvement", "Cheek or nose movement"],
  lips: ["Changement autour des lèvres", "Change around the lips"],
  jaw: ["Mouvement de la mâchoire", "Jaw movement"],
  head: ["Changement de posture", "Head movement"],
  steady: names.steady,
};
const groups = [
  /^brow/,
  /^eye(Blink|Squint|Wide)/,
  /^(cheek|nose)/,
  /^mouth(Smile|Dimple|Frown|Stretch)/,
  /^mouth(Pucker|Funnel|Press|Roll|Shrug|Close|Upper|Lower|Left|Right)/,
  /^jaw/,
];
const clamp = (x) => Math.max(0, Math.min(1, x));
export function measure(points, shapes, width, height) {
  if (!points?.[454]) return null;
  const eyeX = (points[263].x - points[33].x) * width,
    eyeY = (points[263].y - points[33].y) * height;
  if (Math.hypot(eyeX, eyeY) < 32) return null;
  const levels = Object.fromEntries(regions.map((k) => [k, 0]));
  let closed = 0;
  for (const { categoryName: key, score } of shapes || []) {
    if (!Number.isFinite(score)) continue;
    const i = groups.findIndex((rule) => rule.test(key));
    if (i >= 0) levels[regions[i]] = Math.max(levels[regions[i]], clamp(score));
    if (/^eyeBlink/.test(key)) closed += clamp(score) / 2;
  }
  return {
    levels: shapes?.length ? levels : null,
    closed,
    vector: vector(points, shapes, width, height),
    tilt: Math.round((Math.atan2(eyeY, eyeX) * 180) / Math.PI),
    landmarks: points.length,
    channels: shapes?.length || 0,
  };
}
export class Meter {
  constructor() {
    this.reset();
  }
  reset() {
    this.blinks = 0;
    this.closed = false;
    this.trail = [];
    this.last = -Infinity;
    this.since = null;
  }
  add(sample, time) {
    if (!sample) {
      this.reset();
      return null;
    }
    if (this.since == null) this.since = time;
    if (sample.closed > 0.52 && !this.closed) {
      this.closed = true;
      this.shutAt = time;
    }
    if (sample.closed < 0.28 && this.closed) {
      this.closed = false;
      if (time - this.shutAt < 700) this.blinks++;
    }
    if (time - this.last < 95) return;
    this.last = time;
    this.trail = this.trail.filter((p) => time - p.time < 5100);
    this.trail.push({ time, levels: sample.levels });
    return {
      ...sample,
      blinks: this.blinks,
      trail: this.trail,
      elapsed: Math.round(time - this.since),
    };
  }
}

// Only submit a complete run of face frames. The first bet doesn't require speech.
// Wait between requests, and don't repeat an unchanged face when at rest.
export class FaceWindow {
  constructor(compared = false) {
    this.compared = compared;
    this.next = 0;
    this.clear();
  }
  clear() {
    this.frames = [];
    this.last = null;
  }
  add(time, frame, sample, pending = false) {
    if (!frame || !sample) {
      this.clear();
      return;
    }
    if (this.frames.length && time - this.frames.at(-1).time > 550)
      this.clear();
    this.frames = this.frames.filter(
      (p) => time - p.time <= (this.compared ? 2250 : 1850),
    );
    this.frames.push({ time, frame, sample });
    const first = this.frames[0];
    if (
      pending ||
      time < this.next ||
      this.frames.length < 7 ||
      time - first.time < (this.compared ? 1950 : 1350)
    )
      return;
    if (this.last && sample.levels) {
      const moved = this.frames.some(
        (p) =>
          Math.abs(p.sample.tilt - this.last.tilt) >= 4 ||
          regions.some(
            (k) =>
              Math.abs(p.sample.levels?.[k] - this.last.levels?.[k]) >= 0.105,
          ),
      );
      if (!moved) return;
    }
    this.next = time + 3000;
    this.last = sample;
    return { packets: this.frames.slice(), end: time };
  }
}
