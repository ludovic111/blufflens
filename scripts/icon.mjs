import { chromium } from "playwright";
import { readFile, writeFile } from "node:fs/promises";
const logo = await readFile("app/logo.svg", "utf8");
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
});
try {
  const p = await browser.newPage();
  await p.setContent(
    "<style>body{margin:0;display:grid;place-items:center;height:100vh}main{width:83vw;height:83vw;background:linear-gradient(145deg,#242a2e,#101112 80%);border-radius:23%;box-shadow:inset 0 0 0 .4vw #ffffff1a,0 2vw 4vw #0003;display:grid;place-items:center}svg{width:75%}</style><main>" +
      logo +
      "</main>",
  );
  const files = [];
  for (const [name, size] of Object.entries({
    icp4: 16,
    icp5: 32,
    icp6: 64,
    ic07: 128,
    ic08: 256,
    ic09: 512,
    ic10: 1024,
  })) {
    await p.setViewportSize({ width: size, height: size });
    const img = await p.screenshot({ omitBackground: true });
    const head = Buffer.alloc(8);
    head.write(name);
    head.writeUInt32BE(img.length + 8, 4);
    files.push(head, img);
  }
  const header = Buffer.alloc(8);
  header.write("icns");
  header.writeUInt32BE(8 + Buffer.concat(files).length, 4);
  await writeFile("assets/Blufflens.icns", Buffer.concat([header, ...files]));
} finally {
  await browser.close();
}
