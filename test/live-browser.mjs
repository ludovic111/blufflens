import assert from "node:assert/strict";
import { browserCase } from "./helpers.mjs";
import { build } from "esbuild";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { run } from "../server/media.mjs";

// Replace only the detector. A fixed mouth and animated brows exercise silent play.
const client = await build({
  entryPoints: ["app/main.jsx"],
  format: "esm",
  minify: true,
  bundle: true,
  write: false,
  plugins: [
    {
      name: "virtual-face",
      setup(b) {
        b.onLoad({ filter: /app[\\/]mesh\.js$/ }, async ({ path }) => {
          const code = await readFile(path, "utf8");
          return {
            contents:
              code.slice(0, code.indexOf("export async function tracking")) +
              `
       export async function tracking(){
         const mesh=await (await fetch("/mesh.json")).json();
         edges=mesh.f.flatMap(([a,b,c])=>[{start:a,end:b},{start:b,end:c},{start:c,end:a}]);
         const points=mesh.v.map(([x,y])=>({x:.5+x/43,y:.5-y/25}));
         return {close(){},detectForVideo(el,now){
           if(window.noFace)return {faceLandmarks:[]};
           const categories=[{categoryName:"browInnerUp",score:.5+.45*Math.sin(now/290)},
             {categoryName:"eyeBlinkRight",score:now%1700<230?.88:.03},
             {categoryName:"eyeBlinkLeft",score:now%1700<230?.88:.03},
             {categoryName:"mouthPucker",score:.1},
             {categoryName:"cheekSquintLeft",score:.18}];
           return {faceLandmarks:[points],faceBlendshapes:[{categories}]}
         }}
       }`,
          };
        });
      },
    },
  ],
});
await browserCase(
  async ({ base, p, root, calls }) => {
    await p.route("**/main.js", (route) =>
      route.fulfill({
        body: client.outputFiles[0].text,
        contentType: "text/javascript",
      }),
    );
    await p.goto(base + "/?lang=fr");
    await p.getByText("Gemini Decision 2", { exact: true }).waitFor();
    await p.evaluate(() => (window.noFace = true));
    await p.locator(".primary").click();
    await p.getByText("Cadre ton visage").waitFor();
    await p.waitForTimeout(1650);
    assert.equal(calls.length, 0);
    await p.evaluate(() => (window.noFace = false));
    await p.locator(".guide.step0").waitFor();
    await p.locator(".guide.step1").waitFor();
    assert.equal(calls.length, 0);
    await p.locator(".guide.step2").waitFor();
    await p.getByText("Confiance du pari").waitFor();
    assert.match(calls[0].data.input[1].text, /browInnerUp/);
    assert.equal(calls[0].data.input[1].type, "text");
    await p.locator(".evidence summary").click();
    assert.equal(await p.locator(".distances").count(), 1);
    await p.locator(".evidence summary").click();
    assert.equal(calls[0].data.input[0].mime_type, "image/jpeg");
    assert.ok((await p.locator(".signalRow polyline").count()) === 6);
    assert.equal(await p.locator(".betRow strong").innerText(), "82%");
    assert.match(await p.locator(".cue").innerText(), /sourcils/);
    await p.getByTitle("Miroir").click();
    await p.locator(".grades button").last().click();
    await p.screenshot({ path: "test-results/tracking.png", fullPage: true });
    await p.waitForFunction(
      () =>
        Number(document.querySelector(".reveal small")?.textContent.slice(1)) >=
        2,
    );
    await p.locator(".primary").click();
    await p.getByText(/Sauvegardé/).waitFor({ timeout: 70000 });
    assert.ok(calls.length >= 2);
    const dir = join(root, (await readdir(root))[0]),
      files = await readdir(dir);
    for (const pattern of [
      /^montage.mp4$/,
      /^camera\./,
      /^live\./,
      /^events.jsonl$/,
      /^bluff.srt$/,
    ])
      assert.ok(files.some((x) => pattern.test(x)));
    const tracks = await run("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "stream=codec_type",
      "-of",
      "csv=p=0",
      join(dir, "montage.mp4"),
    ]);
    assert.equal(tracks.toString().trim(), "video");
    const events = (await readFile(join(dir, "events.jsonl"), "utf8"))
      .trim()
      .split("\n")
      .map((x) => JSON.parse(x));
    assert.ok(events[0].observed.levels.brows > 0);
    assert.ok(events.some((e) => e.type === "reveal" && e.actual === "bluff"));
    assert.ok(events.filter((e) => e.type === "bet").length > 1);
    assert.equal(await p.locator("video").count(), 0);
    console.log(
      "Silent facial motion, missing face, Gemini payload, confidence, scoring and live video archive OK",
    );
  },
  { save: true },
);
