import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Archive } from "../server/archive.mjs";
import { config, predict } from "../server/providers.mjs";
import { run, withClip, checkMuted, mute } from "../server/media.mjs";
import { FaceWindow, Meter, measure } from "../app/face.mjs";
import { createApp } from "../server/index.mjs";
import { cameraTarget } from "../app/client.js";

export const example = async (length = 0.8) =>
  run("ffmpeg", [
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
    String(length),
    "-metadata",
    "title=hidden answer",
    "-threads",
    "2",
    "-c:v",
    "libvpx",
    "-c:a",
    "libopus",
    "-f",
    "webm",
    "pipe:1",
  ]);
const signal = AbortSignal.timeout(120000);
let clip, raw;
test("Browser-origin guards, missing media and real local mute endpoint", async (t) => {
  const s = createApp({
    env: {},
    site: new URL("../dist/site/", import.meta.url),
  });
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  t.after(() => s.close());
  const base = "http://127.0.0.1:" + s.address().port;
  const doc = await (await fetch(base)).text();
  const key = doc.match(/name="session" content="([^"]+)"/)[1];
  const headers = { "x-blufflens": key, origin: base };
  const post = (route, body, h = headers) =>
    fetch(base + "/" + route, { method: "POST", headers: h, body });
  assert.equal((await post("status", null, {})).status, 403);
  assert.equal(
    (await post("status", null, { ...headers, origin: "https://example.org" }))
      .status,
    403,
  );
  assert.equal((await fetch(base + "/server/index.mjs")).status, 404);
  assert.equal((await post("mute", Buffer.alloc(0))).status, 400);
  assert.equal((await post("mute", "hello")).status, 400);
  assert.equal(
    (await post("predict?mode=bluff&role=voice", "ignored")).status,
    400,
  );
  for (const route of ["login", "logout", "dub", "speech"])
    assert.equal((await post(route, "")).status, 404);
  assert.equal((await fetch(base + "/auth/callback")).status, 404);
  raw = await example();
  assert.equal(
    (
      await post("predict?mode=bluff&role=bluff&provider=gemini", raw).then(
        (r) => r.json(),
      )
    ).error,
    "mute",
  );
  const res = await post("mute", raw);
  assert.equal(res.status, 200);
  clip = Buffer.from(await res.arrayBuffer());
  assert.equal(clip.includes(Buffer.from("hidden answer")), false);
  assert.equal(
    (await post("predict?mode=duel&role=voice&provider=chatgpt", raw)).status,
    400,
  );
});
test("Rejects original audio, handles mp4 remute", async () => {
  await withClip(raw, signal, async (c) =>
    assert.throws(() => checkMuted(c), /mute/),
  );
  const other = await mute(clip, signal);
  await withClip(other, signal, async (c) => {
    checkMuted(c);
    assert.equal(c.v.width, 1280);
  });
});
test("Google project selection filters suggestions and never uses project text as a command", async () => {
  const { availableProjects, access } = await import("../server/google.mjs");
  const rows = [
    { projectId: "another-project" },
    { projectId: "gen-lang-client-123456" },
  ];
  assert.deepEqual(
    await availableProjects(signal, async () => JSON.stringify(rows)),
    ["gen-lang-client-123456"],
  );
  const cmd = async (args) => {
    assert.deepEqual(args, ["auth", "print-access-token", "--quiet"]);
    return "mock";
  };
  assert.equal(
    (await access("gen-lang-client-123456", signal, false, cmd))[
      "x-goog-user-project"
    ],
    "gen-lang-client-123456",
  );
  await assert.rejects(access("bad project!", signal, false, cmd), /project/);
});
test("Only saved Windows live streams use the smaller dual recording profile", () => {
  for (const platform of ["Windows", "Win32", "MacIntel", "Linux x86_64"])
    for (const live of [true, false])
      for (const save of [true, false]) {
        const t = cameraTarget(live, save, platform);
        const compact = live && save && platform.startsWith("Win");
        assert.deepEqual(
          [t.width.ideal, t.height.ideal, t.frameRate.ideal],
          compact ? [640, 360, 18] : [1280, 720, 30],
        );
      }
});
test("Local archive restricts paths, enforces sequential chunks and writes timed bets", async (t) => {
  const tmp = await mkdtemp(join(tmpdir(), "blufflens-store-"));
  t.after(() => rm(tmp, { recursive: true, force: true }));
  const store = new Archive(tmp);
  const send = (path, opts, data) =>
    store.route(
      "/archive/" + path,
      new URLSearchParams(opts),
      Buffer.from(data || ""),
    );
  const { id, name } = await send("open", { mode: "live" });
  const opts = { id, file: "live.webm", index: 0 };
  await assert.rejects(
    send("part", { ...opts, file: "../test.webm" }, "123"),
    /archive/,
  );
  await assert.rejects(
    send("part", { ...opts, id: "unknown" }, "123"),
    /archive/,
  );
  await send("part", opts, "part1");
  await assert.rejects(send("part", opts, "part2"), /archive/);
  await send("part", { ...opts, index: 1 }, "part2");
  assert.equal(
    await readFile(join(tmp, name, "live.webm"), "utf8"),
    "part1part2",
  );
  await assert.rejects(send("open", { mode: "duel" }), /format/);
  await send(
    "event",
    { id },
    JSON.stringify({ type: "bet", start: 1234, end: 2400, text: "Bluff" }),
  );
  assert.match(
    await readFile(join(tmp, name, "bluff.srt"), "utf8"),
    /00:00:01,234 --> 00:00:02,400\nBluff/,
  );
});
test("No ChatGPT client, plan, keys or models in the config or request path", async () => {
  const env = {
    BLUFFLENS_OPENAI_KEY: "unused",
    BLUFFLENS_CHAT_URL: "https://example.org",
    BLUFFLENS_CHAT_MODEL: "unused",
  };
  assert.deepEqual(config(env).enabled, ["manual"]);
  assert.equal(config(env).models, undefined);
  assert.ok(
    !JSON.stringify(
      config({ ...env, BLUFFLENS_GEMINI_KEY: "private-test-key" }),
    ).includes("private-test-key"),
  );
  for (const provider of ["openai", "chatgpt", "compatible"])
    await assert.rejects(predict({ env, provider }), /auth/);
});
const image = Buffer.from([255, 216, 255, ...Array(80).fill(0), 255, 217]);
const options = {
  env: { BLUFFLENS_GEMINI_KEY: "test" },
  provider: "gemini",
  clip: { signal },
  data: image,
  live: true,
};
test("Decision 2 receives only the visual input and asks distinct questions", async () => {
  for (const live of [true, false]) {
    const answer = await predict({
      ...options,
      live,
      data: live ? image : clip,
      fetcher: async (url, init) => {
        assert.equal(
          url,
          "https://generativelanguage.googleapis.com/v1beta/decisions",
        );
        assert.equal(init.headers["x-goog-api-key"], "test");
        const o = JSON.parse(init.body);
        assert.equal(o.model, "gemini-decision-2");
        assert.equal(o.input.length, 1);
        assert.equal(o.input[0].mime_type, live ? "image/jpeg" : "video/mp4");
        assert.deepEqual(
          Buffer.from(o.input[0].data, "base64"),
          live ? image : clip,
        );
        assert.match(o.questions.guess.instructions, /Do not transcribe/);
        assert.match(o.questions.cue.instructions, /Independently/);
        return Response.json({
          answers: {
            guess: {
              choice: "truth",
              probabilities: { truth: 0.68, bluff: 0.32 },
            },
            cue: { choice: "brows" },
          },
        });
      },
    });
    assert.deepEqual(answer, {
      result: "truth",
      source: "gemini-decision-2",
      confidence: 0.68,
      probabilities: { truth: 0.68, bluff: 0.32 },
      cue: "brows",
    });
  }
});
test("Missing, invalid, rejected or faceless bets do not get fabricated scores", async () => {
  const call = (answers, live = true) =>
    predict({
      ...options,
      live,
      fetcher: async () => Response.json({ answers }),
    });
  await assert.rejects(call({}), /format/);
  await assert.rejects(
    call(
      { guess: { choice: "bluff" }, visibility: { choice: "missing" } },
      false,
    ),
    /face/,
  );
  assert.deepEqual(
    await call({
      guess: {
        choice: "bluff",
        confidence: 4,
        probabilities: { truth: 0.45, bluff: 0.9 },
      },
      cue: { choice: "other" },
    }),
    { result: "bluff", source: "gemini-decision-2" },
  );
  await assert.rejects(
    predict({ ...options, data: Buffer.from("not an image") }),
    /media/,
  );
  await assert.rejects(
    predict({
      ...options,
      fetcher: async () => new Response(null, { status: 429 }),
    }),
    /quota/,
  );
  await assert.rejects(
    predict({
      ...options,
      provider: "custom",
      env: { BLUFFLENS_ENDPOINT: "http://example.org" },
    }),
    /endpoint/,
  );
  assert.equal(
    (
      await predict({
        ...options,
        provider: "custom",
        env: { BLUFFLENS_ENDPOINT: "http://127.0.0.1:8765" },
        fetcher: async () => Response.json({ result: "truth" }),
      })
    ).result,
    "truth",
  );
});
test("Landmark measurements filter tiny faces, group expressions and count full blinks", () => {
  const points = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
  assert.equal(measure(points, [], 1280, 720), null);
  points[33].x = 0.4;
  points[263].x = 0.6;
  const sample = measure(
    points,
    [
      { categoryName: "jawOpen", score: 1.2 },
      { categoryName: "browInnerUp", score: 0.63 },
      { categoryName: "eyeBlinkLeft", score: 0.82 },
      { categoryName: "eyeBlinkRight", score: 0.78 },
    ],
    1280,
    720,
  );
  assert.equal(sample.levels.jaw, 1);
  assert.equal(sample.levels.brows, 0.63);
  assert.equal(sample.tilt, 0);
  const meter = new Meter();
  assert.equal(meter.add(sample, 0).blinks, 0);
  assert.equal(meter.add({ ...sample, closed: 0 }, 160).blinks, 1);
  meter.add(sample, 240);
  assert.equal(meter.add({ ...sample, closed: 0 }, 1400).blinks, 1);
  assert.equal(meter.add(null, 1600), null);
  assert.equal(meter.add(sample, 1700).blinks, 0);
});
test("Live bets need a full face window, no mouth motion, cooldown and fresh movement", () => {
  const w = new FaceWindow(),
    bets = [];
  for (let time = 0; time < 8000; time += 100) {
    const window = w.add(
      time,
      {},
      { levels: { brows: time === 6000 ? 0.7 : 0.1 }, tilt: 0 },
    );
    if (window) bets.push(window.end);
  }
  assert.deepEqual(bets, [1400, 6000]);
  w.add(8000, null, null);
  assert.equal(w.frames.length, 0);
  for (const t of [9000, 9200, 9400, 10200, 10300, 10400, 10500])
    assert.equal(w.add(t, {}, { levels: { brows: 1 } }), undefined);
});

import { Calibration, keys, outcome } from "../app/profile.mjs";
import { unpack, compare } from "../server/comparison.mjs";
const series = (level) =>
  Array.from({ length: 21 }, (_, i) => [
    i * 100,
    ...keys.map((k) =>
      k === "browInnerUp"
        ? level
        : k.startsWith("eyeBlink") && i >= 2 && i < 4
          ? 800
          : 0,
    ),
  ]);
const packet = (traces) =>
  Buffer.from(JSON.stringify({ image: image.toString("base64"), traces }));
test("Calibration ignores lead-in, restarts interrupted examples, and preserves completed references", () => {
  const c = new Calibration();
  for (let time = 0; time < 2000; time += 100) c.add(time, {}, {});
  c.add(2000, null, null);
  assert.equal(c.rows.length, 0);
  for (let time = 2100; time <= 5100; time += 100) c.add(time, {}, {});
  assert.equal(c.refs.length, 1);
  assert.equal(c.refs[0][0].time, 3000);
  c.add(5300, null, null);
  for (let time = 5500; time <= 8500; time += 100) c.add(time, {}, {});
  assert.equal(c.refs.length, 2);
  assert.equal(c.refs[1].at(-1).time, 8500);
});
test("Full facial traces and order-independent mapping preserve Gemini weights", async () => {
  const trials = [series(50), series(550), series(95)];
  const run = async (order, choice, traces) =>
    predict({
      ...options,
      data: packet(traces),
      order,
      fetcher: async (url, init) => {
        const body = JSON.parse(init.body);
        assert.equal(body.input.length, 2);
        assert.equal(body.input[0].mime_type, "image/jpeg");
        assert.match(body.input[1].text, /eyeBlinkLeft/);
        assert.doesNotMatch(body.input[1].text, /truth|bluff/i);
        return Response.json({
          answers: {
            guess: {
              choice,
              probabilities:
                choice === "a" ? { a: 0.7, b: 0.3 } : { b: 0.7, a: 0.3 },
            },
            basis: { choice: "brows" },
          },
        });
      },
    });
  const a = await run("ab", "a", trials);
  const b = await run("ba", "b", [trials[1], trials[0], trials[2]]);
  assert.deepEqual(a, b);
  assert.equal(a.result, "truth");
  assert.equal(a.confidence, 0.7);
  assert.equal(a.basis, "brows");
  assert.deepEqual(a.comparison.samples[2].blinks, [[200, 200]]);
  assert.equal(a.comparison.channels, 52);
  assert.equal(a.comparison.geometry, 10);
  assert.ok(JSON.stringify(a).length < 6000);
  assert.equal(
    (await run("ab", "b", [trials[0], trials[0], trials[2]])).result,
    "uncertain",
  );
});
test("Nearly even bets stay neutral and invalid comparison inputs are rejected", async () => {
  const ans = await predict({
    ...options,
    fetcher: async () =>
      Response.json({
        answers: {
          guess: {
            choice: "bluff",
            probabilities: { truth: 0.491, bluff: 0.509 },
          },
        },
      }),
  });
  assert.equal(ans.result, "uncertain");
  assert.equal(
    outcome(ans.result, (fr) => fr),
    "Indécis",
  );
  assert.equal(ans.probabilities.bluff, 0.509);
  const rows = [series(0), series(200), series(150)];
  assert.equal(compare(rows).report.separated, true);
  assert.throws(() => unpack(packet([rows[0]])), /format/);
  rows[0][1][0] = 0;
  assert.throws(() => unpack(packet(rows)), /format/);
  rows[0][1][0] = 100;
  rows[0][1][1] = "prompt";
  assert.throws(() => unpack(packet(rows)), /format/);
  await assert.rejects(
    predict({ ...options, order: "ab", live: false }),
    /format/,
  );
});
