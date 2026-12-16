import assert from "node:assert/strict";
import { browserCase } from "./helpers.mjs";
import { run } from "../server/media.mjs";
await browserCase(async ({ base, p, calls }) => {
  await p.goto(base + "/?lang=fr");
  await p.getByText("Gemini Decision 2", { exact: true }).waitFor();
  await p.evaluate(async () => {
    await document.fonts.ready;
  });
  await p.waitForTimeout(430);
  const ui = await p.locator("body").innerText();
  assert.doesNotMatch(ui, /ChatGPT|Astra|Double jeu|labiale|Sous-titres/i);
  assert.equal(await p.locator("nav button").count(), 2);
  assert.equal(await p.evaluate(() => window.constraints.length), 0);
  for (const [width, height] of [
    [1440, 900],
    [1280, 760],
    [768, 1024],
    [390, 844],
  ]) {
    await p.setViewportSize({ width, height });
    await p.screenshot({
      path: "test-results/home-" + width + ".png",
      fullPage: true,
      animations: "disabled",
    });
    assert.ok(
      await p.evaluate(() => document.body.scrollWidth <= window.innerWidth),
    );
  }
  await p.setViewportSize({ width: 1360, height: 850 });
  await p.getByTitle("Aperçu caméra").click();
  await p.getByText("Cadre ton visage").waitFor();
  assert.equal(calls.length, 0);
  await p.getByTitle("Plein écran").click();
  await p.keyboard.press("Escape");
  await p.getByTitle("Couper la caméra").click();
  await p.locator("nav button").last().click();
  await p.locator(".primary").click();
  await p.getByText("Terminer la prise", { exact: false }).waitFor();
  await p.waitForTimeout(1500);
  await p.locator(".primary").click();
  await p.getByText("Confiance du pari").waitFor();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].data.input[0].mime_type, "video/mp4");
  const input = Buffer.from(calls[0].data.input[0].data, "base64");
  assert.ok(input.length > 1000);
  await p.locator(".grades button").last().click();
  await p.getByTitle("Historique").click();
  await p.getByText("1 / 1 réussis").waitFor();
  await p.keyboard.press("Escape");
  await p.locator(".primary").click();
  const bad = {
    name: "broken.mp4",
    mimeType: "video/mp4",
    buffer: Buffer.from("broken"),
  };
  await p.locator("input[type=file]").setInputFiles(bad);
  await p.getByRole("alert").waitFor();
  assert.equal(calls.length, 1);
  const movie = await run("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=s=320x180:r=15:d=1",
    "-f",
    "lavfi",
    "-i",
    "sine=d=1",
    "-threads",
    "2",
    "-movflags",
    "frag_keyframe+empty_moov",
    "-c:v",
    "mpeg4",
    "-c:a",
    "aac",
    "-f",
    "mp4",
    "pipe:1",
  ]);
  await p
    .locator("input[type=file]")
    .setInputFiles({ name: "audio.mp4", mimeType: "video/mp4", buffer: movie });
  await p.getByText("Confiance du pari").waitFor();
  assert.equal(calls.length, 2);
  await p.locator(".lang").click();
  await p.getByText("Bluff detector").waitFor();
  await p.getByTitle("Settings").click();
  await p.locator("dialog select").first().selectOption("manual");
  await p.keyboard.press("Escape");
  await p.locator("nav button").first().click();
  await p.locator(".primary").click();
  await p.getByText("Center your face").waitFor();
  await p.locator(".primary").click();
  await p.getByText("Camera off").waitFor();
  assert.equal(calls.length, 2);
  console.log(
    "Real tracker on test camera, preview, recording, mute, import, history, controls and mobile layouts OK",
  );
});
