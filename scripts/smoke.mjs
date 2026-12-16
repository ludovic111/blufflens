// Smoke test a portable build with a generated clip, no browser or camera.
import { spawn, execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { setTimeout as wait } from "node:timers/promises";
const app = spawn(process.execPath, [process.argv[2] || "dist/serve.mjs"], {
  stdio: ["ignore", "pipe", "inherit"],
});
try {
  const stdout = createInterface({ input: app.stdout });
  const [line] = await Promise.race([
    once(stdout, "line"),
    wait(10000, null, { ref: false }).then(() => {
      throw Error("No startup");
    }),
  ]);
  const base = line.split(" · ")[1];
  assert.match(base, /^http:\/\/127\.0\.0\.1:\d+$/);
  const html = await (await fetch(base)).text();
  const headers = {
    origin: base,
    "x-blufflens": html.match(/name="session" content="([^"]+)"/)[1],
  };
  const status = await (
    await fetch(base + "/status", { method: "POST", headers })
  ).json();
  assert.ok(status.enabled.includes("manual"));
  const body = execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=size=320x180:rate=25",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440",
    "-t",
    "1",
    "-threads",
    "2",
    "-c:v",
    "mpeg4",
    "-c:a",
    "aac",
    "-f",
    "mp4",
    "-movflags",
    "frag_keyframe+empty_moov",
    "pipe:1",
  ]);
  const muted = await fetch(base + "/mute", { method: "POST", headers, body });
  assert.equal(muted.status, 200);
  const input = Buffer.from(await muted.arrayBuffer());
  const tracks = execFileSync(
    "ffprobe",
    [
      "-v",
      "error",
      "-count_frames",
      "-show_entries",
      "stream=codec_type",
      "-of",
      "csv=p=0",
      "pipe:0",
    ],
    { input },
  );
  assert.equal(tracks.toString().trim(), "video");
  console.log(
    "Portable server, loopback, media conversion and audio removal OK · " +
      process.platform +
      " " +
      process.arch,
  );
} finally {
  app.kill();
}
