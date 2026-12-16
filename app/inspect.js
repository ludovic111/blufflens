import { tracking } from "./mesh.js";
import { mouth } from "./motion.mjs";
import { windowFor } from "./framing.mjs";
function when(video, event, signal, set) {
  return new Promise((resolve, reject) => {
    const done = () => {
      clear();
      resolve();
    };
    const fail = () => {
      clear();
      reject(Error("media"));
    };
    function clear() {
      clearTimeout(timer);
      video.removeEventListener(event, done);
      video.removeEventListener("error", fail);
      signal.removeEventListener("abort", fail);
    }
    const timer = setTimeout(fail, 3500);
    video.addEventListener(event, done);
    video.addEventListener("error", fail);
    signal.addEventListener("abort", fail, { once: true });
    set();
  });
}
// The same mute-only inspection runs for camera and imported clips, once per take.
export async function inspect(url, signal) {
  const v = document.createElement("video");
  v.muted = true;
  v.playsInline = true;
  let engine;
  try {
    await when(v, "loadeddata", signal, () => {
      v.src = url;
      v.load();
    });
    engine = await tracking();
    const rows = [];
    const duration = v.duration;
    if (!Number.isFinite(duration) || duration > 16) return null;
    // Inspect every frame on short phrases, including brief lip closures.
    const step = Math.max(1 / 25, duration / 100);
    for (let i = 0; i * step < duration - 0.015; i++) {
      signal.throwIfAborted();
      const time = i * step;
      if (i)
        await when(v, "seeked", signal, () => {
          v.currentTime = time;
        });
      const points = engine.detectForVideo(v, Math.round(time * 1000) + 1)
        .faceLandmarks[0];
      const b = mouth(points, v.videoWidth, v.videoHeight);
      rows.push(b ? { ...b, time } : null);
    }
    return windowFor(rows, duration, v.videoWidth, v.videoHeight);
  } catch (e) {
    signal.throwIfAborted();
    return null;
  } finally {
    engine?.close();
    v.removeAttribute("src");
    v.load();
  }
}
