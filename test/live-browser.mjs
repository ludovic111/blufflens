import { chromium } from "playwright";
import { build } from "esbuild";
import { readFile, readdir, mkdtemp, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { Archive } from "../server/archive.mjs";
import { createApp } from "../server/index.mjs";
import { run } from "../server/media.mjs";
import { config } from "../server/providers.mjs";

// A deterministic landmark sequence on a real browser camera stream, no personal media.
const root = await mkdtemp(join(tmpdir(), "blufflens-live-"));
await mkdir("test-results", { recursive: true });
const voice = await run("ffmpeg", [
  "-v",
  "error",
  "-f",
  "lavfi",
  "-i",
  "sine=f=510:d=0.54",
  "-f",
  "wav",
  "pipe:1",
]);
let requests = 0;
const env = { BLUFFLENS_ENDPOINT: "http://localhost:8765" };
const server = createApp({
  env,
  site: new URL("../dist/site/", import.meta.url),
  archive: new Archive(root),
  speech: {
    close() {},
    async speak() {
      return voice;
    },
  },
  fetcher: async (_, o) => {
    const data = JSON.parse(o.body);
    if (data.live) {
      assert.equal(data.image.mime, "image/jpeg");
      assert.ok(!data.video);
      requests++;
    }
    return Response.json({
      result: data.role === "bluff" ? "bluff" : "Bonjour la Suisse.",
    });
  },
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  channel: process.env.CHANNEL || undefined,
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ],
});
const page = await browser.newPage({
  locale: "fr-CH",
  viewport: { width: 1376, height: 850 },
});
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("dialog", (d) => d.accept());
page.setDefaultTimeout(30000);
const button = (name) =>
  page.getByRole("button", { name, exact: true }).first();
const click = async (name) => button(name).click();
const waitText = (text) =>
  page.getByText(text, { exact: true }).first().waitFor();
const shot = (name) =>
  page.screenshot({ path: "test-results/" + name + ".png", fullPage: true });
const gesture = () =>
  page.evaluate(() => {
    window.mouthPattern = [
      0, 0, 0, 0.045, 0.09, 0.18, 0.21, 0.16, 0.09, 0.006, 0, 0, 0, 0, 0, 0, 0,
    ];
  });
try {
  const js = await build({
    entryPoints: ["app/main.jsx"],
    minify: true,
    bundle: true,
    write: false,
    format: "esm",
    plugins: [
      {
        name: "test-tracking",
        setup(b) {
          b.onLoad({ filter: /mesh\.js$/ }, async ({ path }) => ({
            contents: (await readFile(path, "utf8")).replace(
              /export async function tracking\(\)[\s\S]*?export function landmarks/,
              `export async function tracking(){
    return{close(){},detectForVideo(){
     let pts=Array.from({length:478},()=>({x:0.5,y:0.55}));
     pts[33].x=.3;pts[263].x=.7;pts[61].x=.42;pts[291].x=.58;pts[13].y=.55;
     pts[14].y=.55+(window.mouthPattern?.shift()||0)*.6;
     return {faceLandmarks:[pts]};
    }}
   }
   export function landmarks`,
            ),
          }));
        },
      },
    ],
  });
  await page.route(origin + "/main.js", (route) =>
    route.fulfill({
      body: Buffer.from(js.outputFiles[0].contents),
      contentType: "text/javascript",
    }),
  );
  // Use the actual provider config and deterministic local voice/archive capabilities.
  // Avoid a second proxied HTTP request on each periodic status refresh.
  await page.route(origin + "/status", (route) =>
    route.fulfill({
      json: { ...config(env), nativeAudio: true, saveDefault: true },
    }),
  );
  await page.goto(origin, { waitUntil: "domcontentloaded", timeout: 45000 });
  await page
    .getByText(/Sauvegarde auto/)
    .first()
    .waitFor();
  assert.equal(await button("Direct").count(), 0);
  await click("Réglages");
  const settings = page.locator("dialog select");
  await settings.nth(0).selectOption("custom");
  await settings.nth(1).selectOption("custom");
  await settings.nth(3).selectOption("0");
  await page.keyboard.press("Escape");
  for (const name of ["voice", "duel"]) {
    if (name === "duel") {
      await click("03 Double jeu");
      await click("Phrase libre");
    }
    assert.equal(await button("Direct").count(), 0);
    const prev = new Set(await readdir(root));
    await shot("one-click-" + name);
    await click("Enregistrer et doubler espace");
    await waitText("REC");
    await waitText("Visage détecté");
    assert.equal(
      await page
        .locator("video")
        .evaluate((v) => v.srcObject.getAudioTracks().length),
      0,
    );
    await page.waitForTimeout(360);
    await gesture();
    await page.locator("video.playback").waitFor({ timeout: 65000 });
    if (await page.getByRole("alert").count())
      throw Error(await page.getByRole("alert").innerText());
    await page.waitForFunction(
      () => document.querySelector("video.playback")?.currentTime > 0,
    );
    await shot("auto-" + name);
    const folder = join(
      root,
      (await readdir(root)).find((n) => !prev.has(n)),
    );
    const files = await readdir(folder);
    assert.ok(
      files.includes("voice.srt") &&
        files.includes("final.mp4") &&
        files.includes("final-voice.wav") &&
        files.includes("silent.mp4"),
    );
    assert.equal(files.includes("bluff.srt"), name === "duel");
    const tracks = await run("ffprobe", [
      "-loglevel",
      "error",
      "-show_entries",
      "stream=codec_type",
      "-of",
      "csv=p=0",
      join(folder, "final.mp4"),
    ]);
    assert.deepEqual(tracks.toString().trim().split(/\s+/).sort(), [
      "audio",
      "video",
    ]);
    assert.match(
      await readFile(join(folder, "voice.srt"), "utf8"),
      /Bonjour la Suisse/,
    );
    await click("Nouvelle prise");
    console.log(
      name +
        " one click, pause detection, automatic prediction and playback, MP4 with speech and captions OK",
    );
  }
  // Exercise both stream sizes in CI. Windows uses the smaller virtual camera
  // for the two simultaneous video encoders. All dubbed takes run at 720p.
  if (process.platform === "win32" || process.env.SMALL_CAMERA === "1")
    await page.evaluate(() => {
      const camera = navigator.mediaDevices.getUserMedia.bind(
        navigator.mediaDevices,
      );
      navigator.mediaDevices.getUserMedia = (constraints) =>
        camera({
          ...constraints,
          video: {
            ...constraints.video,
            width: { exact: 640 },
            height: { exact: 360 },
            frameRate: { ideal: 18 },
          },
        });
    });
  await click("02 Bluff");
  await click("Direct");
  await page.getByRole("switch", { name: "Sous-titres IA" }).check();
  const prev = new Set(await readdir(root));
  console.log("Requesting live camera");
  await click("Activer la caméra espace");
  await waitText("Visage détecté");
  const cameraSize = await page
    .locator("video")
    .evaluate((v) => [v.videoWidth, v.videoHeight]);
  console.log("Live camera ready", cameraSize);
  await click("Lancer le direct espace");
  await waitText("Direct · REC");
  console.log("Bluff live started");
  assert.equal(requests, 0);
  await gesture();
  await page.locator(".lastBet").waitFor();
  await page.locator(".lines b").first().waitFor();
  console.log("Live predictions and captions received");
  assert.match(await page.locator(".lastBet").innerText(), /Bluff/);
  assert.match(
    await page.locator(".lines b").first().innerText(),
    /#1 Bonjour/,
  );
  await shot("live-bluff");
  await page.waitForTimeout(700);
  await click("Arrêter espace");
  console.log("Saving live recording");
  await button("Activer la caméra espace").waitFor({ timeout: 60000 });
  const folder = join(
    root,
    (await readdir(root)).find((n) => !prev.has(n)),
  );
  const files = await readdir(folder);
  assert.ok(
    files.includes("bluff.srt") &&
      files.includes("voice.srt") &&
      files.includes("montage.mp4"),
  );
  assert.equal(requests, 2);
  console.log("Bluff live, optional captions and independent bets OK");
  await click("01 Lecture labiale");
  const blob = await run("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=size=180x320:rate=25",
    "-t",
    "0.74",
    "-threads",
    "2",
    "-c:v",
    "libvpx",
    "-f",
    "webm",
    "pipe:1",
  ]);
  await page.locator("input[type=file]").setInputFiles({
    name: "vertical.webm",
    mimeType: "video/webm",
    buffer: blob,
  });
  await page.waitForFunction(
    () => document.querySelector("video.playback")?.currentTime > 0,
    null,
    { timeout: 60000 },
  );
  assert.deepEqual(
    await page
      .locator("video.playback")
      .evaluate((v) => [v.videoWidth, v.videoHeight]),
    [1280, 720],
  );
  await click("Nouvelle prise");
  console.log("Portrait import, automatic playback and full caption canvas OK");
  await click("Réglages");
  await page.getByRole("switch", { name: "Doublage en un clic" }).uncheck();
  await page.keyboard.press("Escape");
  const previousTakes = new Set(await readdir(root));
  await page
    .locator("input[type=file]")
    .setInputFiles({ name: "test.webm", mimeType: "video/webm", buffer: blob });
  await click("Envoyer pour analyse");
  await click("Faire parler l’IA");
  await page.waitForSelector(".cinema.playing");
  await page.waitForTimeout(430);
  await shot("replay-scan");
  await page.waitForTimeout(810);
  await shot("replay-titles");
  await button("Rejouer la révélation").waitFor({ timeout: 60000 });
  const take = join(
    root,
    (await readdir(root)).find(
      (n) => n.includes("-voice-") && !previousTakes.has(n),
    ),
  );
  assert.ok((await readdir(take)).includes("reveal-1-edit.mp4"));
  assert.equal(await page.getByRole("alert").count(), 0);
  assert.deepEqual(errors, []);
  console.log("Take, animated reveal and saved MP4 OK");
} catch (e) {
  await shot("live-failure");
  console.log((await page.locator("body").innerText()).slice(0, 900), errors);
  throw e;
} finally {
  await browser.close();
  server.close();
  await rm(root, { recursive: true, force: true });
}
