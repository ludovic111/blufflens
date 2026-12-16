# Contributing

Issues and pull requests are welcome. For a new provider, describe its input format, authentication, cost, and what leaves the computer. Include a failure path and a test using a synthetic clip and mocked transport. Work from a branch or a fork. Contributions are accepted under the MIT license.

1. Use Node.js 22.16+ and install FFmpeg with FFprobe, H.264, AAC, VP8 and Opus support.
2. Run `npm ci` and `npm run build`. Start locally with `npm start`.
3. Run `npm test` and `node scripts/smoke.mjs`.
4. Install a test browser with `npx playwright install chromium` or set `CHROME` to your browser executable. Run `npm run test:browser`. The browser suite uses synthetic media, a simulated camera and mocked provider responses.
5. Check the French and English layouts. Keep keyboard controls and reduced motion working. Use `npm run format` before sending a patch.

Do not commit recordings, personal information, account identifiers, real credentials, cookies, logs, generated builds or model responses containing private information. For screenshots use the idle mesh or a synthetic clip. Keep analysis opt-in. Blufflens is a consensual guessing game. Do not use the app for consequential decisions about people.

For a security issue use GitHub private vulnerability reporting if enabled, or contact the maintainer privately before posting exploit details.
