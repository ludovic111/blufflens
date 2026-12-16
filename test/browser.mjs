import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createApp } from "../server/index.mjs";
import { run } from "../server/media.mjs";
import { mkdir } from "node:fs/promises";

const s = createApp({
  env: { BLUFFLENS_ENDPOINT: "http://localhost:4000" },
  site: new URL("../dist/site/", import.meta.url),
  fetcher: async (_, o) =>
    Response.json({
      result: JSON.parse(o.body).role === "voice" ? "red" : "bluff",
    }),
});
await new Promise((r) => s.listen(0, "127.0.0.1", r));
const base = "http://127.0.0.1:" + s.address().port;
await mkdir("test-results", { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  channel: process.env.CHANNEL || undefined,
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ],
});
const p = await browser.newPage({ locale: "fr-CH" });
const errors = [];
p.setDefaultTimeout(10000);
p.on("pageerror", (e) => errors.push(e.message));
p.on("request", (r) => {
  if (!r.url().startsWith(base) && !r.url().startsWith("blob:"))
    errors.push("unexpected network request");
});
p.on("dialog", (d) => d.accept());
const button = (text) => p.getByRole("button", { name: text, exact: true });
const click = async (label) => button(label).first().click();
const visible = async (str) =>
  p.getByText(str, { exact: true }).first().waitFor();
const fill = (blob) =>
  p
    .locator("input[type=file]")
    .setInputFiles({ name: "clip.webm", mimeType: "video/webm", buffer: blob });
const shot = (name) =>
  p.screenshot({
    path: "test-results/" + name + ".png",
    fullPage: true,
    animations: "disabled",
  });
async function layout() {
  for (const [width, height] of [
    [1440, 900],
    [1280, 720],
    [1024, 768],
    [911, 720],
    [820, 1180],
    [768, 1024],
    [390, 844],
    [320, 640],
  ]) {
    await p.setViewportSize({ width, height });
    await p.waitForTimeout(80);
    const excess = await p.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    );
    assert.equal(excess, 0, "overflow " + width);
    if (width === 1440 || width === 390) await shot("home-" + width);
  }
  await p.setViewportSize({ width: 1366, height: 820 });
}
try {
  await p.addInitScript(() => {
    window.spoken = [];
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        getVoices: () => [
          {
            localService: true,
            lang: "fr-FR",
            voiceURI: "sample",
            name: "Test",
          },
        ],
        addEventListener() {},
        cancel() {},
        speak(u) {
          window.spoken.push(u.text);
          u.onend();
        },
      },
    });
    window.SpeechSynthesisUtterance = class {
      constructor(text) {
        this.text = text;
      }
    };
  });
  await p.route(base + "/status", async (route) => {
    const json = await (await route.fetch()).json();
    await route.fulfill({
      json: { ...json, saveDefault: false, nativeAudio: false },
    });
  });
  await p.emulateMedia({ reducedMotion: "reduce" });
  await p.goto(base);
  await p.waitForSelector("canvas.mask");
  await p.waitForFunction(() => {
    const d = document
      .querySelector("canvas")
      .getContext("2d")
      .getImageData(0, 0, 1100, 1100).data;
    return d.some((x) => x > 100);
  });
  await layout();
  console.log("Responsive layouts and idle rendering OK");
  await click("FR");
  await visible("Lip reading");
  await click("EN");
  await click("Raccourcis");
  await visible("Guide du jeu");
  await p.keyboard.press("Escape");
  await fill(Buffer.from("not a video"));
  await p.getByRole("alert").waitFor();
  await click("OK");
  await click("Activer la caméra espace");
  await visible("Hors cadre");
  await click("Agrandir");
  await click("Enregistrer espace");
  await visible("3");
  await p.keyboard.press("Escape");
  await p.keyboard.press("Escape");
  await click("Enregistrer espace");
  await visible("REC");
  await p.waitForTimeout(1100);
  await click("Arrêter espace");
  await visible("Que lit l’IA sur tes lèvres ?");
  await p.waitForFunction(
    () => document.querySelector("video")?.readyState > 0,
  );
  const audioFlag = await p
    .locator("video")
    .evaluate((v) => v.webkitAudioDecodedByteCount || 0);
  assert.equal(audioFlag, 0);
  const d = p.waitForEvent("download");
  await click("MP4 muet");
  const dl = await d;
  assert.equal(dl.suggestedFilename(), "silent-1.mp4");
  const info = await run("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "stream=codec_type",
    "-of",
    "csv=p=0",
    await dl.path(),
  ]);
  assert.equal(info.toString().trim(), "video");
  await click("Original");
  await p.waitForFunction(
    () => document.querySelector("video")?.readyState > 0,
  );
  await p.getByRole("textbox").fill("Mon lama s’appelle Patrick.");
  await click("Valider");
  await visible("Réponse masquée");
  await click("Faire parler l’IA");
  await visible("Mon lama s’appelle Patrick.");
  assert.equal(
    await p.evaluate(() => window.spoken.at(-1)),
    "Mon lama s’appelle Patrick.",
  );
  await click("Rejouer la révélation");
  await click("Faire parler l’IA");
  console.log(
    "Camera, countdown, cancel, speech, silent export and original OK",
  );
  const blob = await run("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=c=teal:s=160x90",
    "-t",
    "0.44",
    "-threads",
    "2",
    "-c:v",
    "libvpx",
    "-f",
    "webm",
    "pipe:1",
  ]);
  await click("02 Bluff");
  await fill(blob);
  await click("Bluff");
  await click("Révéler le pari");
  await click("Vérité");
  await click("Compter les points");
  await visible("Bluff 0/1");
  await click("Corriger le score");
  await click("Bluff");
  await click("Compter les points");
  await visible("Bluff 1/1");
  console.log("Standalone bluff and scoring corrections OK");
  await click("03 Double jeu");
  for (let i = 0; i < 10; i++) {
    await fill(blob);
    if (i === 0) {
      await click("Rouge");
      await click("Bluff");
      await shot("hidden");
    } else {
      if (i === 1) {
        await click("Changer de modèle");
        const models = p.locator("dialog select");
        await models.nth(0).selectOption("custom");
        await models.nth(1).selectOption("custom");
        await p.keyboard.press("Escape");
      }
      await click("Envoyer pour analyse");
      await visible("Quel est son pari ?");
      await click("Envoyer pour analyse");
    }
    await click("Faire parler l’IA");
    await click("Révéler le pari");
    if (i === 0) {
      await shot("reveal");
      await p.setViewportSize({ width: 320, height: 640 });
      await shot("reveal-mobile");
      await p.setViewportSize({ width: 1366, height: 820 });
    }
    await button("Rouge").first().click();
    await button("Noire").last().click();
    await click("Compter les points");
    await visible("Lèvres 1/1 · Bluff 1/1");
    await click(i === 9 ? "Bilan" : "Nouvelle prise");
  }
  await visible("Partie terminée");
  await shot("summary");
  await click("Prises");
  const ex = p.waitForEvent("download");
  await click("Exporter les résultats · JSON");
  const fs = await import("node:fs/promises");
  const json = JSON.parse(await fs.readFile(await (await ex).path(), "utf8"));
  assert.equal(json.length, 12);
  assert.equal(
    json.filter((r) => r.mode === "duel" && r.bluffPoint && r.voicePoint)
      .length,
    10,
  );
  assert.equal(
    json.some((r) => r.original || r.url),
    false,
  );
  await p.keyboard.press("Escape");
  await click("Nouvelle partie");
  await p.locator("dialog .primary").click();
  await visible("Manche 1 / 10");
  console.log(
    "10 rounds, mixed providers, manual reveal, JSON results and reset OK",
  );
  await click("Prises");
  await click("Effacer la session");
  await click("Confirmer la suppression des prises");
  await p.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException("no", "NotAllowedError");
    };
  });
  await click("Activer la caméra espace");
  await p.getByRole("alert").waitFor();
  assert.deepEqual(errors, []);
  console.log("Denied camera and zero uncaught errors OK");
} catch (e) {
  await shot("failure");
  console.error((await p.locator("body").innerText()).slice(0, 1500));
  throw e;
} finally {
  await browser.close();
  s.close();
}
