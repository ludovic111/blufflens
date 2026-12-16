import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { generateKeyPair, SignJWT } from "jose";
import { Account } from "../server/auth.mjs";
import { config, completion, astra, predict } from "../server/providers.mjs";
import {
  run,
  withClip,
  checkMuted,
  mute,
  readFrames,
} from "../server/media.mjs";
import { score, normalize, roles } from "../app/game.mjs";
import { createApp } from "../server/index.mjs";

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
test("No provider or account configured by default", () => {
  assert.deepEqual(config({}, new Account()).enabled, ["manual"]);
  assert.deepEqual(roles("duel"), ["voice", "bluff"]);
  assert.equal(normalize("duel", "voice", "NOIRE. "), "black");
  assert.equal(normalize("duel", "voice", "blue"), null);
  assert.equal(normalize("bluff", "bluff", "Vérité"), "truth");
  assert.equal(normalize("voice", "voice", " à vous "), "à vous");
});
test("All spoken, hidden and predicted color combinations and abstention", () => {
  for (const said of ["red", "black"])
    for (const actual of ["red", "black"])
      for (const voice of ["black", "red", "?"])
        for (const bluff of ["truth", "bluff"]) {
          const s = score({ mode: "duel", voice, bluff }, said, actual);
          assert.equal(s.voicePoint, Number(voice === said));
          assert.equal(
            s.bluffPoint,
            Number((bluff === "truth") === (actual === said)),
          );
        }
});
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
  raw = await example();
  const res = await post("mute", raw);
  assert.equal(res.status, 200);
  clip = Buffer.from(await res.arrayBuffer());
  assert.equal(clip.includes(Buffer.from("hidden answer")), false);
  assert.equal(
    (await post("predict?mode=duel&role=voice&provider=chatgpt", raw)).status,
    400,
  );
});
test("Rejects original audio, handles mp4 remute, samples frames correctly", async () => {
  await withClip(raw, signal, async (c) =>
    assert.throws(() => checkMuted(c), /mute/),
  );
  const other = await mute(clip, signal);
  await withClip(other, signal, async (c) => {
    checkMuted(c);
    assert.equal(c.v.width, 1280);
    const frames = await readFrames(c, {
      end_seconds: 0.6,
      frames: {
        fps: 5,
        crop: { x: 0, y: 0, width: 400, height: 350 },
        size: { width: 96, height: 76 },
      },
    });
    assert.equal(frames.length, 3);
    assert.equal(frames[1].timestamp_seconds, 0.2);
    assert.match(frames[0].image_url, /^data:image\/jpeg;base64,/);
    await assert.rejects(readFrames(c, { frames: { fps: 10000 } }), /range/);
    await assert.rejects(
      readFrames(c, {
        frames: { crop: { x: -9, y: 0, width: 10, height: 20 } },
      }),
      /crop/,
    );
  });
});
test("OAuth validates state, PKCE, signed nonce and catalog, keeping tokens in memory", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "bluff-auth-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const acc = new Account(dir);
  const params = new URL(await acc.begin("http://127.0.0.1:5000")).searchParams;
  const id = "oaiapp_test";
  const callback = new URLSearchParams({
    code: "stub",
    client_id: id,
    state: params.get("state"),
  });
  await assert.rejects(acc.finish(new URLSearchParams("state=wrong")), /oauth/);
  assert.equal(params.get("code_challenge_method"), "S256");
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const jwt = await new SignJWT({ nonce: params.get("nonce") })
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer("https://auth.openai.com")
    .setSubject("user")
    .setExpirationTime("5m")
    .setAudience(id)
    .sign(privateKey);
  const mock = async (url, opts) => {
    if (url.endsWith("token")) {
      assert.equal(opts.body.get("client_id"), id);
      assert.equal(opts.body.get("redirect_uri"), params.get("redirect_uri"));
      assert.ok(opts.body.get("code_verifier"));
      return Response.json({
        scope: "chatgpt.tokens.use.direct",
        id_token: jwt,
        access_token: "fake-session",
        expires_in: 200,
      });
    }
    return Response.json({
      models: [
        { visibility: "list", slug: "gpt-6.3-astra" },
        { visibility: "hidden", slug: "no" },
      ],
    });
  };
  await acc.finish(callback, mock, publicKey);
  assert.equal(acc.active.models.length, 1);
  assert.ok(!(await readFile(acc.file, "utf8")).includes("fake-session"));
  await assert.rejects(acc.finish(callback, mock, publicKey), /oauth/);
  acc.logout();
  assert.equal(acc.active, null);
  const again = new URL(await acc.begin("http://127.0.0.1:5001")).searchParams;
  assert.equal(again.get("client_id"), id);
  callback.set("state", again.get("state"));
  await assert.rejects(acc.finish(callback, mock, publicKey));
  assert.equal(acc.active, null);
});
const stream = (output) =>
  new Response(
    "data: " +
      JSON.stringify({ type: "response.completed", response: { output } }) +
      "\n\n",
  );
test("Stateless video loop includes metadata, ordered frames and the model text", async () => {
  await withClip(clip, signal, async (c) => {
    let n = 0;
    const result = await astra({
      clip: c,
      token: "test",
      model: "gpt-6.3-astra",
      prompt: "read",
      fetcher: async (url, o) => {
        const body = JSON.parse(o.body);
        assert.equal(body.store, false);
        assert.equal(body.stream, true);
        const last = body.input.at(-1);
        if (++n === 1)
          return stream([{ type: "video_metadata_call", call_id: "a" }]);
        if (n === 2) {
          assert.equal(last.output.has_audio, false);
          return stream([
            {
              type: "video_read_call",
              call_id: "b",
              video_id: "take",
              frames: { fps: 5 },
              modalities: ["frames"],
            },
          ]);
        }
        assert.ok(last.output.frames.length >= 3);
        return stream([
          {
            type: "message",
            content: [{ type: "output_text", text: "salut" }],
          },
        ]);
      },
    });
    assert.equal(result, "salut");
    await assert.rejects(
      astra({ clip: c, fetcher: async () => stream([]) }),
      /unseen/,
    );
    await assert.rejects(
      completion(new Response("data: [DONE]\n").body),
      /provider/,
    );
  });
});
test("Decision 2, API errors and custom adapters use only muted input", async () => {
  await withClip(clip, signal, async (c) => {
    const args = {
      clip: c,
      data: clip,
      role: "bluff",
      mode: "duel",
      provider: "gemini",
      lang: "fr",
      env: { BLUFFLENS_GEMINI_KEY: "test" },
    };
    const out = await predict({
      ...args,
      fetcher: async (url, o) => {
        const data = JSON.parse(o.body);
        assert.equal(data.model, "gemini-decision-2");
        assert.equal(data.input[0].data, clip.toString("base64"));
        assert.deepEqual(Object.keys(data.questions.guess.criteria), [
          "truth",
          "bluff",
        ]);
        return Response.json({ answers: { guess: { choice: "truth" } } });
      },
    });
    assert.equal(out.result, "truth");
    for (const [code, why] of [
      [401, "auth"],
      [403, "denied"],
      [429, "quota"],
      [500, "provider"],
    ])
      await assert.rejects(
        predict({
          ...args,
          fetcher: async () => new Response("", { status: code }),
        }),
        new RegExp(why),
      );
    await assert.rejects(
      predict({ ...args, fetcher: async () => Response.json({}) }),
      /format/,
    );
    const custom = await predict({
      ...args,
      provider: "custom",
      env: { BLUFFLENS_ENDPOINT: "http://localhost:3333" },
      fetcher: async () => Response.json({ result: "bluff" }),
    });
    assert.equal(custom.result, "bluff");
    await assert.rejects(
      predict({
        ...args,
        provider: "custom",
        env: { BLUFFLENS_ENDPOINT: "http://example.net" },
      }),
      /endpoint/,
    );
    const comp = await predict({
      ...args,
      provider: "compatible",
      env: {
        BLUFFLENS_CHAT_URL: "https://example.org",
        BLUFFLENS_CHAT_MODEL: "vision",
      },
      fetcher: async (url, o) => {
        assert.equal(
          JSON.parse(o.body).messages[0].content[1].type,
          "image_url",
        );
        return Response.json({ choices: [{ message: { content: "truth" } }] });
      },
    });
    assert.equal(comp.result, "truth");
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
