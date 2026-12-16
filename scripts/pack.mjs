import { mkdir, rm, cp, copyFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
const target = resolve("release", "Blufflens");
await rm(target, { recursive: true, force: true });
await mkdir(target, { recursive: true });
const apple = join(target, "Blufflens.app", "Contents");
await mkdir(join(apple, "MacOS"), { recursive: true });
// All launchers share the same bundled client and loopback server.
await cp("dist", join(apple, "Resources"), { recursive: true });
await copyFile(
  "assets/Blufflens.icns",
  join(apple, "Resources", "Blufflens.icns"),
);
await writeFile(
  join(apple, "Info.plist"),
  `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>Blufflens</string>
<key>CFBundleName</key><string>Blufflens</string>
<key>CFBundleIdentifier</key><string>io.github.ludovic111.blufflens</string>
<key>CFBundleIconFile</key><string>Blufflens.icns</string>
<key>CFBundleShortVersionString</key><string>1.2.0</string>
<key>CFBundleVersion</key><string>3</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>LSUIElement</key><true/>
</dict></plist>`,
);
await writeFile(
  join(apple, "MacOS", "Blufflens"),
  `#!/bin/sh
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/google-cloud-sdk/bin:$PATH"
cd "$(dirname "$0")/../Resources" || exit 1
if ! command -v node >/dev/null || ! command -v ffmpeg >/dev/null || ! command -v ffprobe >/dev/null; then
  osascript -e 'display dialog "Install Node.js 22+ and FFmpeg first." with title "Blufflens" buttons {"OK"}'
  exit 1
fi
exec node serve.mjs --open
`,
  { mode: 0o755 },
);
await writeFile(
  join(target, "Start.cmd"),
  '@echo off\r\ncd /d "%~dp0"\r\nnode "Blufflens.app\\Contents\\Resources\\serve.mjs" --open\r\nif errorlevel 1 pause\r\n',
);
await writeFile(
  join(target, "start.sh"),
  '#!/bin/sh\ncd "$(dirname "$0")" || exit 1\nexec node Blufflens.app/Contents/Resources/serve.mjs --open\n',
  { mode: 0o755 },
);
for (const file of ["LICENSE", "README.md", "CONTRIBUTING.md"])
  await copyFile(file, join(target, file)).catch((e) => {
    if (e.code !== "ENOENT") throw e;
  });
