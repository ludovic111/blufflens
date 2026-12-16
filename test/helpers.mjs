import { chromium } from "playwright";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Archive } from "../server/archive.mjs";
import { createApp } from "../server/index.mjs";
import assert from "node:assert/strict";

export async function browserCase(test, { save = false, key = true } = {}) {
  const root = await mkdtemp(join(tmpdir(), "blufflens-browser-"));
  await mkdir("test-results", { recursive: true });
  const calls = [],
    errors = [];
  const server = createApp({
    env: key ? { BLUFFLENS_GEMINI_KEY: "test" } : {},
    site: new URL("../dist/site/", import.meta.url),
    archive: new Archive(root),
    fetcher: async (url, o) => {
      const data = JSON.parse(o.body);
      calls.push({ url, data });
      const matching = !!data.questions.guess.criteria.a;
      return Response.json({
        answers: {
          guess: {
            choice: matching ? "b" : "bluff",
            confidence: 0.82,
            probabilities: matching
              ? { b: 0.82, a: 0.18 }
              : { bluff: 0.82, truth: 0.18 },
          },
          cue: { choice: "brows" },
        },
      });
    },
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + server.address().port;
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || undefined,
    channel: process.env.CHANNEL || undefined,
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  });
  const p = await browser.newPage({
    locale: "fr-CH",
    viewport: { width: 1440, height: 900 },
  });
  p.setDefaultTimeout(20000);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("request", (r) => {
    if (!r.url().startsWith(base) && !r.url().startsWith("blob:"))
      errors.push("External request");
  });
  p.on("dialog", (d) => d.accept());
  await p.route("**/status", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), saveDefault: save },
    });
  });
  await p.addInitScript(() => {
    const media = navigator.mediaDevices;
    const capture = media.getUserMedia.bind(media);
    window.constraints = [];
    media.getUserMedia = (o) => {
      window.constraints.push(o);
      return capture(o);
    };
  });
  try {
    await test({ base, p, calls, root, errors });
    assert.deepEqual(errors, []);
    assert.ok(
      await p.evaluate(() =>
        window.constraints.every((o) => o.audio === false),
      ),
    );
  } catch (e) {
    console.error(errors, (await p.locator("body").innerText()).slice(0, 810));
    throw e;
  } finally {
    await browser.close();
    server.close();
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  }
}
