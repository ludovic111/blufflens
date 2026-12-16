import { nativeAudio } from "./speech.mjs";
import { movieDir } from "./archive.mjs";
import { access } from "./google.mjs";
import { readFrames, speechFrames, AppError } from "./media.mjs";
import { normalize, promptFor, readPrompt } from "../app/game.mjs";
export async function request(fetcher, url, body, headers, signal) {
  const res = await fetcher(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal,
    redirect: "error",
  });
  if (!res.ok)
    throw new AppError(
      {
        401: "auth",
        403: "denied",
        402: "quota",
        429: "quota",
        413: "length",
        400: "unsupported",
        404: "unsupported",
      }[res.status] || "provider",
    );
  return res;
}
export async function completion(stream) {
  let line = "",
    done,
    text = "";
  const decoder = new TextDecoder();
  const consume = (l) => {
    if (!l.startsWith("data:")) return;
    const raw = l.slice(5).trim();
    if (raw === "[DONE]") return;
    const ev = JSON.parse(raw);
    if (ev.type === "response.output_text.delta") text += ev.delta;
    if (ev.type === "response.completed") done = ev.response;
    if (["response.failed", "response.incomplete", "error"].includes(ev.type))
      throw new AppError("provider");
  };
  for await (const bytes of stream) {
    line += decoder.decode(bytes, { stream: true });
    const lines = line.split("\n");
    line = lines.pop();
    for (const l of lines) consume(l);
  }
  consume(line + decoder.decode());
  if (!done?.output) throw new AppError("provider");
  return {
    output: done.output,
    text:
      text ||
      done.output
        .flatMap((item) => item.content || [])
        .filter((p) => p.type === "output_text")
        .map((p) => p.text)
        .join(""),
  };
}
export async function astra({ clip, prompt, model, token, fetcher = fetch }) {
  const input = [
    {
      role: "user",
      content: [
        {
          type: "input_video_reference",
          execution: "client",
          video_id: "take",
        },
        { type: "input_text", text: prompt },
      ],
    },
  ];
  let seen = 0,
    bytes = 0;
  for (let i = 0; i < 7; i++) {
    const payload = {
      model,
      tools: [{ type: "video_read", execution: "client" }],
      store: false,
      stream: true,
      include: ["reasoning.encrypted_content"],
      input,
    };
    const r = await request(
      fetcher,
      "https://api.openai.com/v1/responses",
      payload,
      { Authorization: "Bearer " + token },
      clip.signal,
    );
    const { output, text } = await completion(r.body);
    input.push(...output);
    const calls = output.filter((o) =>
      ["video_metadata_call", "video_read_call"].includes(o.type),
    );
    if (!calls.length) {
      if (!seen) throw new AppError("unseen");
      return text;
    }
    for (const call of calls) {
      if (call.video_id && call.video_id !== "take")
        throw new AppError("unsupported");
      const item = {
        type: call.type + "_output",
        execution: "client",
        call_id: call.call_id,
      };
      if (call.type === "video_metadata_call")
        item.output = {
          duration_seconds: clip.duration,
          width: clip.v.width,
          height: clip.v.height,
          source_fps: 25,
          has_audio: false,
        };
      else {
        item.status = "completed";
        try {
          if (call.modalities && !call.modalities.includes("frames"))
            throw new AppError("mute");
          const frames = await readFrames(clip, call);
          const size = frames.reduce((s, f) => s + f.image_url.length, 0);
          if (size + bytes > 42000000) throw new AppError("length");
          bytes += size;
          seen += frames.length;
          item.output = { frames };
        } catch {
          item.output =
            "Silent video. Request a shorter range of frames at lower resolution.";
        }
      }
      input.push(item);
    }
  }
  throw new AppError("provider");
}
export function config(env, account) {
  const enabled = ["manual"];
  if (account?.active) enabled.push("chatgpt");
  if (env.BLUFFLENS_GOOGLE_PROJECT || env.BLUFFLENS_SELECTED_PROJECT)
    enabled.push("google");
  if (env.BLUFFLENS_GEMINI_KEY) enabled.push("gemini");
  if (env.BLUFFLENS_OPENAI_KEY) enabled.push("openai");
  if (env.BLUFFLENS_ENDPOINT) enabled.push("custom");
  if (env.BLUFFLENS_CHAT_URL && env.BLUFFLENS_CHAT_MODEL)
    enabled.push("compatible");
  return {
    enabled,
    nativeAudio,
    saveDefault: process.platform === "darwin",
    movieDir,
    models: account?.active?.models || [],
    failure: !!account?.failure,
    custom: env.BLUFFLENS_CHAT_MODEL,
    project: env.BLUFFLENS_SELECTED_PROJECT,
  };
}
export async function predict({
  env,
  account,
  clip,
  data,
  mode,
  role,
  lang,
  provider,
  model,
  fetcher = fetch,
  live = false,
  framing,
}) {
  if (!config(env, account).enabled.includes(provider))
    throw new AppError("auth");
  // A live mix allows free-form speech. The two-color challenge belongs to Take.
  const prompt = promptFor(
    live && role === "voice" ? "voice" : mode,
    role,
    lang,
  );
  const series =
    live && role === "voice" && data[0] === 91 ? liveSeries(data) : null;
  const strip = live && !series ? jpeg(data) : null;
  const visualPrompt = series
    ? readPrompt(lang, series.fps)
    : live && role === "voice"
      ? prompt +
        " The tiles show a silent mouth in chronological order, left to right, top to bottom. A new row continues the same phrase. Return only the short spoken fragment or ?."
      : prompt;

  let raw, source;
  if (provider === "openai" || provider === "chatgpt") {
    if (
      provider === "chatgpt" &&
      !account.active.models.some((m) => m.id === model)
    )
      throw new AppError("model");
    source = provider === "openai" ? "gpt-6.3-astra" : model;
    if (live || provider === "chatgpt") {
      const reader = role === "voice" && !live;
      const sampling = reader ? speechFrames(clip, framing) : null;
      const frames = live
        ? series?.images || [strip]
        : (
            await readFrames(
              clip,
              sampling || {
                frames: {
                  fps: Math.min(10, 24 / clip.duration),
                  size: {
                    width: 384,
                    height: Math.max(
                      2,
                      Math.min(
                        480,
                        Math.round((384 * clip.v.height) / clip.v.width),
                      ),
                    ),
                  },
                },
              },
            )
          ).map((f) => f.image_url);
      const instruction =
        reader && mode === "voice"
          ? readPrompt(lang, sampling.frames.fps)
          : visualPrompt;
      const res = await request(
        fetcher,
        "https://api.openai.com/v1/responses",
        {
          model: source,
          store: false,
          stream: true,
          ...(source === "gpt-6.3-astra"
            ? {
                reasoning: {
                  effort: reader ? "high" : series ? "medium" : "low",
                },
              }
            : {}),
          input: [
            {
              role: "user",
              content: [
                { type: "input_text", text: instruction },
                ...frames.map((image_url) => ({
                  type: "input_image",
                  image_url,
                  detail: "low",
                })),
              ],
            },
          ],
        },
        {
          Authorization:
            "Bearer " +
            (provider === "chatgpt"
              ? account.active.token
              : env.BLUFFLENS_OPENAI_KEY),
        },
        clip.signal,
      );
      raw = (await completion(res.body)).text;
    } else
      raw = await astra({
        clip,
        prompt,
        model: source,
        token:
          provider === "openai"
            ? env.BLUFFLENS_OPENAI_KEY
            : account.active.token,
        fetcher,
      });
  } else if (provider === "gemini" || provider === "google") {
    if (role !== "bluff") throw new AppError("unsupported");
    source = "gemini-decision-2";
    if (data.length > 13500000) throw new AppError("length");
    const headers =
      provider === "gemini"
        ? { "x-goog-api-key": env.BLUFFLENS_GEMINI_KEY }
        : await access(
            env.BLUFFLENS_SELECTED_PROJECT || env.BLUFFLENS_GOOGLE_PROJECT,
            clip.signal,
            !env.BLUFFLENS_SELECTED_PROJECT,
          );
    const payload = {
      model: source,
      input: [
        {
          type: live ? "image" : "video",
          mime_type: live ? "image/jpeg" : "video/mp4",
          data: data.toString("base64"),
        },
      ],
      questions: {
        guess: {
          type: "choice",
          instructions:
            "A consenting player is playing a bluffing game. Guess their role in this round, guessing randomly if needed.",
          criteria: {
            truth: "The player was asked to tell the truth.",
            bluff: "The player was asked to bluff.",
          },
        },
      },
    };
    const res = await request(
      fetcher,
      "https://generativelanguage.googleapis.com/v1beta/decisions",
      payload,
      headers,
      clip.signal,
    );
    raw = (await res.json()).answers?.guess?.choice;
  } else if (provider === "compatible" || provider === "custom") {
    const chat = provider === "compatible";
    const url = new URL(chat ? env.BLUFFLENS_CHAT_URL : env.BLUFFLENS_ENDPOINT);
    if (
      url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      )
    )
      throw new AppError("endpoint");
    const token = chat ? env.BLUFFLENS_CHAT_TOKEN : env.BLUFFLENS_TOKEN;
    source = chat ? env.BLUFFLENS_CHAT_MODEL : "Custom";
    const payload = chat
      ? {
          model: source,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: visualPrompt },
                ...(live
                  ? [{ image_url: strip }]
                  : await readFrames(clip, {
                      frames: {
                        fps: Math.min(8, 40 / clip.duration),
                        size: { width: 480, height: 270 },
                      },
                    })
                ).map((f) => ({
                  type: "image_url",
                  image_url: { url: f.image_url },
                })),
              ],
            },
          ],
        }
      : {
          role,
          mode,
          prompt: visualPrompt,
          lang,
          ...(live
            ? {
                image: { mime: "image/jpeg", base64: data.toString("base64") },
                live: true,
              }
            : {
                video: { mime: "video/mp4", base64: data.toString("base64") },
              }),
        };
    const response = await request(
      fetcher,
      url,
      payload,
      token ? { Authorization: "Bearer " + token } : {},
      clip.signal,
    );
    const result = await response.json();
    raw = chat ? result.choices?.[0]?.message?.content : result.result;
  } else throw new AppError("unsupported");
  const result = normalize(
    live && role === "voice" ? "voice" : mode,
    role,
    raw,
  );
  if (typeof result !== "string") throw new AppError("format");
  return { result, source };
}

function jpeg(data) {
  if (
    !Buffer.isBuffer(data) ||
    data.length > 512000 ||
    data.length < 32 ||
    data[0] !== 255 ||
    data[1] !== 216 ||
    data[2] !== 255 ||
    data.at(-2) !== 255 ||
    data.at(-1) !== 217
  )
    throw new AppError("media");
  return "data:image/jpeg;base64," + data.toString("base64");
}

function liveSeries(data) {
  let parsed;
  try {
    parsed = JSON.parse(data.toString());
  } catch {
    throw new AppError("media");
  }
  const [fps, ...urls] = parsed;
  if (
    !Number.isFinite(fps) ||
    fps < 1 ||
    fps > 30 ||
    urls.length < 3 ||
    urls.length > 48
  )
    throw new AppError("media");
  return {
    fps,
    images: urls.map((url) => {
      if (typeof url !== "string" || !url.startsWith("data:image/jpeg;base64,"))
        throw new AppError("media");
      return jpeg(Buffer.from(url.slice(23), "base64"));
    }),
  };
}
