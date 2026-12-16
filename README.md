# Blufflens

A visual bluffing game for macOS, Windows and Linux. Play live or record a short clip. Gemini Decision 2 bets on bluff or truth while the local face tracker draws a moving mesh and six expression traces. The camera runs without a microphone. English and French are built in.

> **Does it work? About halfway.** I told it I breathe oxygen. It called my bluff.
>
> We haven't measured its accuracy. If you can help it stop accusing people of photosynthesis, [send a pull request](CONTRIBUTING.md). Better calibration, smarter ways to call a tie and reproducible tests are especially welcome.

![Blufflens camera preview showing an anonymous point cloud and the facial activity panel](assets/studio.png)

## Play

1. Ask a consenting player to tell the truth or bluff. Keep the answer out of sight. A silent reaction works too.
2. Choose **Live** or **Clip**. Previewing the camera only runs the local tracker. Press **Start live** for repeated bets, or **Record** for a single clip up to 15 seconds. You can also import an MP4, MOV or WebM file up to 80 MB.
3. In Gemini Live, follow the two on-screen prompts. Give one truthful example and then one bluff, three seconds each. Wait for **Your turn** and play freely. The model chooses which reference your new movement most resembles. Open the evidence row for the distances by region. Reveal the actual answer below the bet. **History** keeps the bets for this tab, scores the answers you reveal and exports JSON.
4. Press Space to start or stop when the page has focus. Escape ends a live session. Keep the tab visible during filming. Switching tabs ends a live session and starts saving when auto-save is on.

**Play for fun.** A face cannot establish whether someone is lying. The confidence shown is the weight Gemini assigned to its game choice. The highlighted movement is a separate observation. The game abstains when the chosen weight is below 55% or both movement profiles are too similar. An abstention is never scored. These are game thresholds. The six graphs show the highest estimated expression coefficient within each region over five seconds, scaled to 0–100. Blink counts and tilt are local estimates. These measurements cannot establish intent. Only record with consent. Never use this for surveillance or decisions about people.

## Quick start

Install [Node.js](https://nodejs.org/) 22.16 or newer and [FFmpeg](https://ffmpeg.org/download.html) including FFprobe and libx264. Both tools must be on your PATH. Use a current Chromium browser with camera and H.264 support.

Download and extract the [portable release](https://github.com/ludovic111/blufflens/releases/latest). Keep its files together. All three launchers use the client, model and local server inside the app bundle.

| Platform | Start |
| --- | --- |
| macOS | Open `Blufflens.app` or run `sh start.sh` from the extracted directory. |
| Windows | Run `Start.cmd`. |
| Linux | Run `sh start.sh`. |

For a source build, run `npm ci`, `npm run build`, then `npm start`. The build downloads a checksum-verified face model from Google unless you have already placed `face_landmarker.task` in the project root. The app opens a local loopback address in your browser. Use the launcher each time you start a new session.

## Connect Gemini

With no credentials, you can track facial movements, record and review clips locally. The app starts with Gemini when configured. Use your own secret manager to set environment variables in the launcher's process before starting it. The release contains no accounts or credentials.

- Set `BLUFFLENS_GEMINI_KEY` to use your own [Gemini Decisions API](https://ai.google.dev/gemini-api/docs/decisions-api) key. Launch from that same environment. On macOS you can run `sh start.sh` in the configured shell.
- Alternatively, use an existing Google Cloud CLI session. In Settings, select a local project for which you have access. The command-line credentials need the appropriate scope. With application default credentials, set `BLUFFLENS_GOOGLE_PROJECT` before starting the app.
- Each bet uses one request against the selected provider. The reference images and numeric profiles increase the input token count for Gemini Live. Check provider pricing and quota before playing. You can select **No model** in Settings for local tracking only.

**Custom adapter.** Set `BLUFFLENS_ENDPOINT` to a trusted HTTPS endpoint or a loopback HTTP service. A local service can work without a key. Set `BLUFFLENS_TOKEN` for optional bearer authentication. The JSON POST includes `mode` and `role` set to `bluff`, plus `prompt`, `lang` and `live`. An `image` object for live or `video` object for clips contains `mime` and `base64`. Return `{"result":"truth"}` or `{"result":"bluff"}`. Custom adapters only provide the bet. There is no automatic fallback to another provider.

## Recording and privacy

- Camera capture requests video only. Gemini Live compares three rows of eight chronological face crops, two references and a new window of about two seconds. In the same request it receives the timing, blink durations, statistics from up to 52 expression coefficients and ten geometry measures, time series for eight dynamic signals and distances by region. Both reference samples are reused for each bet in that session. Only the app knows which example is which. The custom adapter continues to receive a four-by-four JPEG without these measures. Fresh movement can trigger another request after three seconds. Only one live bet runs at a time. Tracking continues between bets.
- Recording or importing a clip starts one analysis with the selected model. FFmpeg removes audio, subtitles and original metadata before transmission. The provider receives the entire silent clip, including its background. The selected provider's terms apply.
- Auto-save defaults to on for macOS. Check the footer before playing. Files go to a new session folder under `~/Movies/Blufflens` on macOS or `~/Videos/Blufflens` elsewhere. Saved files remain after you close the tab. An **imported original** can contain audio and metadata.
- Live writes the clean camera feed, the rendered stream and a silent H.264 edit called `montage.mp4`. Saved Windows sessions request 640 × 360 at 18 fps to keep both encoders running. Other sessions request 1280 × 720 at 30 fps. A clip folder contains the original and `silent.mp4`. Bets produce `bluff.srt` and an `events.jsonl` log with timestamps and scores. Wait for the save to finish before quitting.
- Version 1.2 removes the previous sign-in client, lip reader, voice renderer and combined game. Quit old sessions when upgrading. If you previously granted an account connection, manage it separately in that account's settings. Older saved footage remains on disk.

## Development

[Contributions](CONTRIBUTING.md) are welcome. Application code is [MIT](LICENSE). The canonical [face mesh](https://github.com/google-ai-edge/mediapipe/blob/master/mediapipe/modules/face_geometry/data/canonical_face_model.obj) and MediaPipe runtime are provided by Google under [Apache 2.0](assets/mediapipe.LICENSE). The idle mesh is sampled and shaded by Blufflens. The [face landmarker model](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) and third-party packages retain their own terms. See NOTICE.txt inside the portable build for bundled license texts. Node.js and FFmpeg are separate system dependencies.
