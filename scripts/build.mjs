import { build } from "esbuild";
import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir, cp, copyFile } from "node:fs/promises";
await mkdir("dist", { recursive: true });
await mkdir("dist/site", { recursive: true });
const task = "face_landmarker.task";
const url =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/" +
  task;
let buf = await readFile(task).catch(() => null);
if (!buf) buf = Buffer.from(await (await fetch(url)).arrayBuffer());
if (
  createHash("sha256").update(buf).digest("hex") !==
  "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff"
)
  throw Error("Wrong face landmarker checksum");
await writeFile("dist/site/" + task, buf);
await cp("node_modules/@mediapipe/tasks-vision/wasm", "dist/site/wasm", {
  recursive: true,
});
for (const font of ["geist", "geist-mono"])
  await copyFile(
    "node_modules/@fontsource-variable/" +
      font +
      "/files/" +
      font +
      "-latin-wght-normal.woff2",
    "dist/site/" + font + ".woff2",
  );
await cp("app/index.html", "dist/site/index.html");
await cp("app/style.css", "dist/site/style.css");
await cp("app/logo.svg", "dist/site/logo.svg");
await cp("server/voice.swift", "dist/voice.swift");
const mesh = { v: [], f: [] };
for (const line of (await readFile("assets/face.obj", "utf8")).split("\n")) {
  const [key, ...parts] = line.trim().split(/\s+/);
  if (key === "v") mesh.v.push(parts.map(Number));
  if (key === "f") mesh.f.push(parts.map((p) => parseInt(p) - 1));
}
await writeFile("dist/site/mesh.json", JSON.stringify(mesh));
await build({
  entryPoints: ["app/main.jsx"],
  outdir: "dist/site",
  format: "esm",
  bundle: true,
  splitting: true,
  minify: true,
  target: "es2022",
  legalComments: "eof",
});
await build({
  entryPoints: ["server/index.mjs"],
  outfile: "dist/serve.mjs",
  format: "esm",
  bundle: true,
  platform: "node",
  target: "node22",
  legalComments: "eof",
});
const licenses = [
  "assets/mediapipe.LICENSE",
  "node_modules/@fontsource-variable/geist/LICENSE",
  "node_modules/@fontsource-variable/geist-mono/LICENSE",
  ...["react", "react-dom", "scheduler"].map(
    (x) => "node_modules/" + x + "/LICENSE",
  ),
  "node_modules/lucide-react/LICENSE",
  "node_modules/jose/LICENSE.md",
];
await writeFile(
  "dist/NOTICE.txt",
  (
    await Promise.all(
      licenses.map(async (p) => p + "\n\n" + (await readFile(p, "utf8"))),
    )
  ).join("\n\n"),
);
