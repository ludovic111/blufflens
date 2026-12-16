// Distances in face-relative units keep changes of scale and head roll out of the gate.
export function mouth(points, w, h) {
  if (!points?.[454]) return null;
  const d = (a, b) =>
    Math.hypot(
      (points[a].x - points[b].x) * w,
      (points[a].y - points[b].y) * h,
    );
  const scale = d(33, 263);
  const width = d(61, 291);
  if (width < 18 || scale < 42) return null;
  return {
    x: ((points[61].x + points[291].x) * w) / 2,
    y: ((points[13].y + points[14].y) * h) / 2,
    scale,
    size: Math.min(scale * 1.33, w, h * 1.5),
    features: [
      d(13, 14) / scale,
      width / scale,
      d(0, 17) / scale,
      d(78, 308) / scale,
    ],
  };
}

export class Gate {
  constructor(max = 1550, pause = 165) {
    this.pause = pause;
    this.max = max;
    this.reset();
  }
  reset() {
    this.recent = [];
    this.active = [];
    this.motion = 0;
    this.hits = 0;
    this.first = 0;
  }
  flush() {
    const packets = this.active;
    const end = this.motion;
    const valid = this.hits >= 3 && end - this.first >= 100;
    this.reset();
    if (valid) return { packets, end };
  }
  feed(time, features, frame) {
    const prev = this.recent.at(-1);
    if (!features || (prev && time - prev.time > 500)) {
      this.reset();
      if (!features) return;
    }
    const current = { time, features, frame };
    const moving = this.recent.some(
      (s) =>
        (time - s.time < 150 || s === prev) &&
        (Math.abs(features[0] - s.features[0]) > 0.024 ||
          Math.abs(features[1] - s.features[1]) > 0.041 ||
          Math.abs(features[2] - s.features[2]) > 0.032),
    );
    this.recent = this.recent.filter((s) => time - s.time < 180);
    if (moving) {
      if (!this.active.length) {
        this.active = [...this.recent];
        this.first = time;
      }
      this.hits++;
      this.motion = time;
    }
    this.recent.push(current);
    if (!this.active.length) return;
    this.active.push(current);
    if (time - this.motion >= this.pause || time - this.first >= this.max)
      return this.flush();
  }
}

export function sample(packets, count = 16) {
  const n = Math.min(count, packets.length);
  return Array.from(
    { length: n },
    (_, i) =>
      packets[Math.round((i * (packets.length - 1)) / Math.max(1, n - 1))],
  );
}

// Bound both in-flight work and backlog. If overloaded, favor the freshest unsubmitted phrase.
export class Pipeline {
  constructor(predict, deliver, fail, limit = 2) {
    this.predict = predict;
    this.deliver = deliver;
    this.fail = fail;
    this.limit = limit;
    this.queue = [];
    this.inflight = 0;
    this.control = new AbortController();
  }
  add(fragment) {
    if (this.control.signal.aborted) return;
    if (this.queue.length >= this.limit) {
      const dropped = !!this.pending;
      this.pending = fragment;
      return dropped;
    }
    const item = { fragment };
    this.queue.push(item);
    this.inflight++;
    Promise.resolve()
      .then(() => this.predict(fragment, this.control.signal))
      .then((result) => {
        item.result = result;
        item.done = true;
        if (this.control.signal.aborted) return;
        while (this.queue[0]?.done) {
          const next = this.queue.shift();
          this.deliver(next.result, next.fragment);
        }
      })
      .catch((e) => {
        if (!this.control.signal.aborted) {
          this.stop();
          this.fail(e);
        }
      })
      .finally(() => {
        this.inflight--;
        if (this.pending && this.queue.length < this.limit) {
          const next = this.pending;
          this.pending = null;
          this.add(next);
        }
      });
  }
  stop() {
    this.control.abort();
    this.queue = [];
    this.pending = null;
  }
}
