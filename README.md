# Blufflens

A camera game for Windows, macOS and Linux with live captions, speech and a take-by-take studio. See what a model can read from a silent clip, play a round of bluff, or try both at once. The interface speaks English and French.

![Blufflens camera preview with an anonymous point cloud and a lip tracking guide](assets/studio.png)

## Play

- **Lip reading** — Say something, then let a local system voice read the model’s guess. Compare it with the original recording.
- **Bluff** — Tell a short story. Reveal the model’s bet and mark whether it guessed correctly.
- **Double play** — Shuffle five truth slips and five bluff slips. Draw one and a playing card off camera. Say “My card is red” or “My card is black” following the slip. Return the card to the shuffled deck. Lock in both guesses, reveal them, and enter the spoken and real colors. Play ten rounds. Each correct guess earns a point on its own scoreboard.

A bluff prediction is a party game. Facial motion cannot establish honesty. Only film consenting participants. Do not use this for identification, surveillance or decisions about people.

## Record and dub

Connect a vision model in Settings. For Double play, select a bluff model too. With a supported local voice installed, press **Record and dub**. Wait for the countdown, mouth one short phrase, then pause for about a second. You can stop manually. The limit is 15 seconds. With one-click dubbing enabled, recording or choosing **Import and dub** sends the silent take or extracted frames to the providers shown in the panel.

The local face tracker estimates the active interval and crop. The ChatGPT reader sees a sequence of up to 80 chronological images, sampled at up to 25 fps. Keep your face close, well lit and steady. Lip reading is ambiguous and two runs can disagree. An unclear response is shown without speaking. A local voice is fitted to the estimated speech interval. The picture may be retimed slightly. This is phrase-level timing, not phoneme alignment. The result plays automatically with captions. Double play adds a guess at the end. You can choose free speech or a ten-round card game.

**Live is available in Bluff only.** Enable the camera and press **Start live**. Mouth motion triggers a face image sequence for each bet. Optional captions send separate mouth images to the lip reader. The microphone remains off. Keep the tab visible. Stop, Escape or hiding the tab ends live analysis. The displayed timing is an estimate from the last movement. When overloaded, the app keeps the latest pending fragment and counts skips.

Each analysis uses the selected provider's quota. For a staged reveal, disable one-click dubbing. You can also transfer any silent clip manually. Original microphone audio is optional and stays local.

## Editing files

Auto-save is on by default on macOS. You can toggle it in Settings on all platforms. Check the footer before you start filming or import a clip. A new folder is created under `~/Movies/Blufflens` on macOS or `~/Videos/Blufflens` elsewhere. A clip may contain sensitive footage. Clearing history leaves saved files on disk.

- When auto-save is enabled for Live on Windows, the app requests 640 × 360 at 18 fps to keep both video encoders running. Recorded takes and other desktop platforms request 1280 × 720 at 30 fps.
- For Live, the folder contains the clean camera feed, the rendered stream and an H.264 edit called `montage.mp4`. Speech and bets have separate subtitle files (`voice.srt`, `bluff.srt`) when available. `events.jsonl` includes model sources and timings.
- A dubbed take includes the original, the silent copy, `final.mp4`, `final-voice.wav`, subtitle files for available results and a local event log. Staged reveals are saved separately.
- Wait for export to finish before quitting. The app writes live sources in chunks so that a failed conversion leaves the sources available. Keep enough space for the sources and the edit. Browser-only speech can be heard but cannot be captured by the native recorder.

## Quick start

Install [Node.js](https://nodejs.org/) 22.16 or newer and [FFmpeg](https://ffmpeg.org/download.html) with FFprobe and libx264. Both executables must be on your PATH. Use a modern browser with camera support and an installed local speech voice. Google Chrome and Safari can play the silent H.264 files.

Download and extract the [portable release](https://github.com/ludovic111/blufflens/releases/latest). Keep the extracted folder together. The bundled web client and local server are inside the macOS bundle on every platform.

| Platform | Start |
| --- | --- |
| macOS | Open Blufflens.app, or run `sh start.sh` in Terminal. The bundle is not notarized. |
| Windows | Run `Start.cmd` or `node Blufflens.app/Contents/Resources/serve.mjs --open` in the extracted directory. |
| Linux | Run `sh start.sh` in the extracted directory. |

To run from source instead:

```sh
git clone https://github.com/ludovic111/blufflens.git
cd blufflens
npm ci
npm run build
npm start
```

For recorded speech use macOS system voices, Windows System.Speech or Linux eSpeak NG. Install local French or English voices as needed. The macOS app uses `say` by default. To avoid starting a speech process for each line, you can compile the included local renderer once with your Mac's Swift compiler. From the extracted folder, run:

```sh
cd Blufflens.app/Contents/Resources
swiftc voice.swift -o voice-worker
```

The build downloads Google's face landmark model and verifies its SHA-256 digest. The launcher opens a local tab on 127.0.0.1. It exits after about five minutes without a tab heartbeat. Save your clips before reloading or closing. Opening a new server creates a fresh session.

## Connect a model

No account or key ships with the app. Manual transfer is the initial mode. Open Settings to choose distinct providers for speech and bluffing.

**Without an API key**

1. Use **Manual transfer** with any assistant accepting videos. Save the silent MP4, copy the prompt, attach the file yourself and enter the reply. For example, use [ChatGPT Work](https://help.openai.com/en/articles/8555545-uploading-files-audio-and-videos-to-chatgpt) or the [Google AI Studio Decisions playground](https://aistudio.google.com/apps/bundled/gemini-decisions-api-playground?fullscreenApplet=true). In the playground use a choice question with the options `truth` and `bluff`.
2. For an eligible account, select **Continue with ChatGPT**. This uses the [open-source OAuth flow](https://developers.openai.com/siwc/token-sharing-open-source) and your ChatGPT plan or credits. Select a vision model such as GPT-6.3 Astra if available. The ChatGPT connector sends ordered image frames through the Responses API. Access varies by account. You can still transfer a clip manually.
3. For an existing Google Cloud CLI account, sign in with `gcloud auth login` and select **Choose AI Studio project** in Settings. Select a suggested AI Studio project or enter an authorized project ID. Selection lasts for this session. Alternatively, configure your own [application default credentials](https://ai.google.dev/gemini-api/docs/oauth) with the Google Cloud CLI and a project that has the Gemini API enabled. Set `BLUFFLENS_GOOGLE_PROJECT` to that project's ID before launch. A standard Cloud CLI grant may lack the required OAuth scope. The project selector cannot grant that permission. Selecting this provider sends requests against that project. Confirm your [quota and billing](https://ai.google.dev/gemini-api/docs/pricing#gemini-decision-2) before use.

**Optional API and local adapters**

Set environment variables only in the process that starts the server. Use your own secret manager. No key is needed when using an unauthenticated local endpoint. Remote custom URLs must use HTTPS. Only enable endpoints you trust.

| Variable | Protocol |
| --- | --- |
| `BLUFFLENS_OPENAI_KEY` | Optional OpenAI API billing for GPT-6.3 Astra with [client-side video reads](https://developers.openai.com/api/docs/guides/tools-video-understanding/). |
| `BLUFFLENS_GEMINI_KEY` | Optional Gemini [Decisions API](https://ai.google.dev/gemini-api/docs/decisions-api) with Decision 2 for bluff only. |
| `BLUFFLENS_CHAT_URL`, `BLUFFLENS_CHAT_MODEL` | Full OpenAI-compatible chat completions endpoint and a vision model supporting multiple images. Optional `BLUFFLENS_CHAT_TOKEN`. Sends up to 40 ordered JPEG frames. |
| `BLUFFLENS_ENDPOINT` | Full custom POST endpoint. Optional `BLUFFLENS_TOKEN` for bearer authentication. See below. |

The custom adapter receives JSON with `role` (voice or bluff), `mode` (voice, bluff or duel), `lang`, `prompt`, and `video` containing `mime` and `base64`. Live requests have `live: true` and an `image` object with `mime: "image/jpeg"` and `base64` in place of `video`. Return JSON such as `{"result":"truth"}`. Use `truth` or `bluff` for the bluff role, `red`, `black` or `?` for the voice role in a Take duel, and a short sentence otherwise. Video never goes to a fallback provider automatically.

## Recording and privacy

- Record or import MP4, MOV or WebM. Keep takes under 15 seconds and 80 MB. FFmpeg creates an H.264 file without audio, subtitles or original metadata. The optional original audio is for local review.
- Your browser retains takes in memory in this tab. Download originals, silent copies and the session JSON from the review or history controls. Temporary conversion files are removed after requests. A forced process exit can leave temporary files in the OS temp directory.
- Face landmarks run locally. During live sessions or explicit take analysis, the selected provider receives silent video or derived frames and a prompt. Its own terms apply. The registration ID and random host ID live in the user's .blufflens directory. ChatGPT tokens stay in process memory. Disconnect in Settings to end the session. Revoke access from ChatGPT to remove the grant.
- Use 1/2/3 for modes, Space to start or stop, F for focus, Escape to cancel. Turn off the microphone in Settings if you only need silent takes. Use a local system voice for playback. If the browser lists no voices, install one or try another browser.

## Development

[Contributions](CONTRIBUTING.md) are welcome. Application code is [MIT](LICENSE). The canonical [face mesh](https://github.com/google-ai-edge/mediapipe/blob/master/mediapipe/modules/face_geometry/data/canonical_face_model.obj) and MediaPipe runtime are provided by Google under [Apache 2.0](assets/mediapipe.LICENSE). The idle mesh is sampled and shaded by Blufflens. The [face landmarker model](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) and third-party packages retain their own terms. See NOTICE.txt inside the portable build for bundled license texts. Node.js and FFmpeg are separate system dependencies.
