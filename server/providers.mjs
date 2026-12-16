import { unpack, compare, matchQuestion } from "./comparison.mjs";
import { movieDir } from "./archive.mjs";
import { access } from "./google.mjs";
import { AppError } from "./media.mjs";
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
export function config(env) {
  const enabled = [];
  if (env.BLUFFLENS_GEMINI_KEY) enabled.push("gemini");
  if (env.BLUFFLENS_GOOGLE_PROJECT || env.BLUFFLENS_SELECTED_PROJECT)
    enabled.push("google");
  if (env.BLUFFLENS_ENDPOINT) enabled.push("custom");
  enabled.push("manual");
  return {
    app: "blufflens",
    version: "1.3.0",
    enabled,
    saveDefault: process.platform === "darwin",
    movieDir,
    project: env.BLUFFLENS_SELECTED_PROJECT,
  };
}
export async function predict({
  env,
  clip,
  data,
  live = false,
  order = null,
  provider,
  lang,
  fetcher = fetch,
}) {
  if (!config(env).enabled.includes(provider)) throw new AppError("auth");
  let comparison;
  if (order != null) {
    if (
      !live ||
      !["gemini", "google"].includes(provider) ||
      !["ab", "ba"].includes(order)
    )
      throw new AppError("format");
    const { image, traces } = unpack(data);
    jpeg(image);
    data = image;
    comparison = compare(traces);
  } else if (live) jpeg(data);
  let stats = {},
    raw,
    source;
  if (provider === "custom") {
    const url = new URL(env.BLUFFLENS_ENDPOINT);
    if (
      url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      )
    )
      throw new AppError("endpoint");
    source = "Custom";
    const payload = {
      mode: "bluff",
      role: "bluff",
      lang,
      live,
      prompt:
        "Make a playful truth or bluff bet in a consenting game, based only on visible facial movement. Never interpret speech. Return JSON with result truth or bluff. If an image, read the grid left to right, top to bottom.",
      [live ? "image" : "video"]: {
        mime: live ? "image/jpeg" : "video/mp4",
        base64: data.toString("base64"),
      },
    };
    const res = await request(
      fetcher,
      url,
      payload,
      env.BLUFFLENS_TOKEN
        ? { Authorization: "Bearer " + env.BLUFFLENS_TOKEN }
        : {},
      clip.signal,
    );
    raw = (await res.json()).result;
  } else if (provider === "gemini" || provider === "google") {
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
        ...(comparison ? [{ type: "text", text: comparison.text }] : []),
      ],
      questions: {
        ...(!live
          ? {
              visibility: {
                type: "choice",
                instructions:
                  "Is one real human face clearly visible for at least part of this video?",
                criteria: {
                  visible: "A real face can be seen clearly.",
                  missing:
                    "No identifiable face is visible, or only test patterns, graphics or objects are visible.",
                },
              },
            }
          : {}),
        guess: comparison
          ? matchQuestion
          : {
              type: "choice",
              instructions:
                (live
                  ? "A silent sequence of face crops arranged in rows, read left to right from the top. "
                  : "Silent face video. ") +
                "A consenting player is playing a bluffing game. Make a playful bet from changes in expression only. Do not transcribe or interpret speech. If the evidence is ambiguous, keep the options evenly weighted.",
              criteria: {
                truth: "The player was asked to tell the truth.",
                bluff: "The player was asked to bluff.",
              },
            },
        cue: {
          type: "choice",
          instructions:
            (comparison
              ? "Inspect only X, the final row, and its time series. "
              : live
                ? "Read the grid of silent frames from left to right, top to bottom. "
                : "Inspect the silent clip. ") +
            "Independently of the bet, which visible movement changes the most? Ignore identity and speech. Pick steady if nothing stands out.",
          criteria: {
            brows: "Raising or drawing together the eyebrows.",
            eyes: "Blinking or narrowing the eyes.",
            cheeks: "Cheeks lifting or nose wrinkling.",
            lips: "Lip corners lifting, tightening or pursing.",
            jaw: "Jaw opening or shifting.",
            head: "Head tilting or turning.",
            steady: "No distinct change is visible.",
          },
        },
        ...(comparison
          ? {
              basis: {
                type: "choice",
                instructions:
                  "Which measured region best distinguishes whether X resembles A or B? Check the X vs A / X vs B gap and whether the references differ. Pick unclear when evidence is weak.",
                criteria: {
                  brows: "Brow motion",
                  eyes: "Eyelid motion",
                  gaze: "Eye orientation",
                  cheeks: "Cheeks or nose",
                  smile: "Lip corners",
                  lips: "Lip shapes",
                  jaw: "Jaw movement",
                  head: "Head pose",
                  unclear: "No distinctive feature",
                },
              },
            }
          : {}),
      },
    };
    const res = await request(
      fetcher,
      "https://generativelanguage.googleapis.com/v1beta/decisions",
      payload,
      headers,
      clip.signal,
    );
    const { guess, cue, visibility, basis } = (await res.json()).answers || {};
    if (!live && visibility?.choice === "missing") throw new AppError("face");
    raw = guess?.choice;
    const valid = (n) => Number.isFinite(n) && n >= 0 && n <= 1;
    let probs = guess?.probabilities;
    if (comparison) {
      if (!["a", "b"].includes(raw)) throw new AppError("format");
      const truth = order[0],
        bluff = order[1];
      raw = raw === truth ? "truth" : "bluff";
      probs = { truth: probs?.[truth], bluff: probs?.[bluff] };
      const report = comparison.report;
      const [first, second, target] = report.samples;
      stats.comparison = {
        samples:
          truth === "a" ? [first, second, target] : [second, first, target],
        channels: report.channels,
        geometry: report.geometry,
        separated: report.separated,
        regions: report.regions.map((r) => ({
          name: r.name,
          apart: r.apart,
          truth: r[truth],
          bluff: r[bluff],
        })),
      };
      if (report.regions.some((r) => r.name === basis?.choice))
        stats.basis = basis.choice;
    }
    if (valid(guess?.confidence)) stats.confidence = guess.confidence;
    if (
      valid(probs?.truth) &&
      valid(probs?.bluff) &&
      Math.abs(probs.truth + probs.bluff - 1) < 0.015
    ) {
      stats.probabilities = { truth: probs.truth, bluff: probs.bluff };
      if (valid(probs[raw])) stats.confidence ??= probs[raw];
    }
    if (Object.hasOwn(payload.questions.cue.criteria, cue?.choice))
      stats.cue = cue.choice;
  } else throw new AppError("unsupported");
  if (raw !== "truth" && raw !== "bluff") throw new AppError("format");
  if (comparison && !comparison.report.separated) stats.uncertain = "similar";
  else if (comparison && stats.confidence == null) stats.uncertain = "missing";
  else if ((stats.probabilities?.[raw] ?? stats.confidence) < 0.55)
    stats.uncertain = "close";
  return { result: stats.uncertain ? "uncertain" : raw, source, ...stats };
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
}
