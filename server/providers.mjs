import { readFrames, run, AppError } from "./media.mjs";
import { normalize, promptFor } from "../app/game.mjs";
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
  if (env.BLUFFLENS_GOOGLE_PROJECT) enabled.push("google");
  if (env.BLUFFLENS_GEMINI_KEY) enabled.push("gemini");
  if (env.BLUFFLENS_OPENAI_KEY) enabled.push("openai");
  if (env.BLUFFLENS_ENDPOINT) enabled.push("custom");
  if (env.BLUFFLENS_CHAT_URL && env.BLUFFLENS_CHAT_MODEL)
    enabled.push("compatible");
  return {
    enabled,
    models: account?.active?.models || [],
    failure: !!account?.failure,
    custom: env.BLUFFLENS_CHAT_MODEL,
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
}) {
  if (!config(env, account).enabled.includes(provider))
    throw new AppError("auth");
  const prompt = promptFor(mode, role, lang);
  let raw, source;
  if (provider === "openai" || provider === "chatgpt") {
    if (
      provider === "chatgpt" &&
      !account.active.models.some((m) => m.id === model)
    )
      throw new AppError("model");
    source = provider === "openai" ? "gpt-6.3-astra" : model;
    raw = await astra({
      clip,
      prompt,
      model: source,
      token:
        provider === "openai" ? env.BLUFFLENS_OPENAI_KEY : account.active.token,
      fetcher,
    });
  } else if (provider === "gemini" || provider === "google") {
    if (role !== "bluff") throw new AppError("unsupported");
    source = "gemini-decision-2";
    if (data.length > 13500000) throw new AppError("length");
    const headers =
      provider === "gemini"
        ? { "x-goog-api-key": env.BLUFFLENS_GEMINI_KEY }
        : {
            "x-goog-user-project": env.BLUFFLENS_GOOGLE_PROJECT,
            Authorization:
              "Bearer " +
              (
                await run(
                  process.platform === "win32" ? "cmd.exe" : "gcloud",
                  process.platform === "win32"
                    ? [
                        "/d",
                        "/c",
                        "gcloud.cmd auth application-default print-access-token",
                      ]
                    : ["auth", "application-default", "print-access-token"],
                  clip.signal,
                  16000,
                ).catch(() => {
                  throw new AppError("auth");
                })
              )
                .toString()
                .trim(),
          };
    const payload = {
      model: source,
      input: [
        {
          type: "video",
          mime_type: "video/mp4",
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
                { type: "text", text: prompt },
                ...(
                  await readFrames(clip, {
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
          prompt,
          lang,
          video: { mime: "video/mp4", base64: data.toString("base64") },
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
  const result = normalize(mode, role, raw);
  if (typeof result !== "string") throw new AppError("format");
  return { result, source };
}
