import React, { useEffect, useRef, useState } from "react";
import { Clapperboard, Radio, MicOff } from "lucide-react";
import { api, openArchive } from "./client.js";
import { Gate, mouth, sample, Pipeline } from "./motion.mjs";
import { liveFilm } from "./production.js";
function faceCrop(video, points) {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 128;
  const w = video.videoWidth,
    h = video.videoHeight;
  const cx = ((points[234].x + points[454].x) * w) / 2,
    cy = ((points[10].y + points[152].y) * h) / 2;
  const side = Math.min(
    w,
    h,
    Math.max(h * 0.35, Math.abs(points[152].y - points[10].y) * h * 1.31),
  );
  tile
    .getContext("2d")
    .drawImage(
      video,
      Math.max(0, Math.min(w - side, cx - side / 2)),
      Math.max(0, Math.min(h - side, cy - side / 2)),
      side,
      side,
      0,
      0,
      128,
      128,
    );
  return tile;
}
function sequence(packets) {
  const snapshots = sample(packets, 48);
  const duration = (snapshots.at(-1).time - snapshots[0].time) / 1000;
  const fps = Math.min(25, Math.max(1, (snapshots.length - 1) / duration));
  return JSON.stringify([
    fps,
    ...snapshots.map((p) => p.frame.voice.toDataURL("image/jpeg", 0.87)),
  ]);
}
function crop(video, b) {
  const tile = document.createElement("canvas");
  tile.width = 256;
  tile.height = 176;
  const h = (b.size * 88) / 128;
  const x = Math.max(0, Math.min(video.videoWidth - b.size, b.x - b.size / 2));
  const y = Math.max(0, Math.min(video.videoHeight - h, b.y - h / 2));
  tile.getContext("2d").drawImage(video, x, y, b.size, h, 0, 0, 256, 176);
  return tile;
}
function mosaic(frames, kind = "voice") {
  const height = kind === "voice" ? 88 : 128;
  const selected = sample(frames);
  const panel = document.createElement("canvas");
  panel.width = 512;
  panel.height = Math.ceil(selected.length / 4) * height;
  const c = panel.getContext("2d");
  for (const [i, f] of selected.entries())
    c.drawImage(f.frame[kind], (i % 4) * 128, Math.floor(i / 4) * height);
  return new Promise((resolve, reject) =>
    panel.toBlob(
      (b) => (b ? resolve(b) : reject(Error("media"))),
      "image/jpeg",
      0.87,
    ),
  );
}
export const directProviders = ["compatible", "chatgpt", "openai", "custom"];
const blank = { state: "standby", lines: [], skipped: 0 };
export function useDirect({
  phase,
  setPhase,
  lock,
  prefs,
  config,
  stream,
  closeCamera,
  stopVoice,
  speak,
  error,
  lang,
  flip,
  mode,
  unlock,
  setElapsed,
  setNotice,
  save,
  markSaved,
}) {
  const [preference, setStyle] = useState(null),
    [status, show] = useState(blank);
  const current = useRef(null),
    view = useRef({}),
    sensor = useRef(null);
  const style = preference ?? (prefs.bluff === "gemini" ? "direct" : "take");
  const direct = mode === "bluff" && style === "direct";
  const captions = directProviders.includes(prefs.voice) && prefs.liveCaptions;
  const ready = [...directProviders, "google", "gemini"].includes(prefs.bluff);
  useEffect(() => {
    show(blank);
  }, [mode]);
  const running = phase === "live";
  const update = (changes) => show((s) => ({ ...s, ...changes }));
  const change = (next) => {
    if (lock.current || style === next) return;
    closeCamera();
    setStyle(next);
    setNotice("");
    show(blank);
    setElapsed(0);
  };
  const end = async (reason) => {
    const s = current.current;
    if (!s) return;
    current.current = null;
    clearInterval(s.timer);
    clearTimeout(s.clear);
    s.pipeline?.stop();
    s.bets?.stop();
    clearTimeout(s.betClear);
    stopVoice();
    setPhase("saving");
    show((last) => ({ ...last, state: "standby", caption: "" }));
    let saving;
    if (s.stopFilm) saving = s.stopFilm();

    closeCamera();
    try {
      if (saving) {
        await saving;
        markSaved(s.archive.name);
      }
    } catch {
      reason = reason || "archive";
    }
    if (reason) error(reason);
    unlock();
  };
  function fail(s, e) {
    if (current.current === s) void end(e.message);
  }
  async function start() {
    if (lock.current || !stream || !ready || !direct) return;
    if (view.current.failed) return error("tracking");
    lock.current = true;
    stopVoice();
    setNotice("");
    setElapsed(0);
    show(blank);
    const gate = new Gate(5200, 340);
    const providerName = (key) =>
      ({
        chatgpt: prefs.model.toUpperCase(),
        openai: "GPT-6.3 ASTRA",
        google: "GEMINI DECISION 2",
        gemini: "GEMINI DECISION 2",
        custom: "HTTP",
        compatible: config.custom,
      })[prefs[key]];
    const s = (current.current = {
      gate,
      start: performance.now(),
      levels: [],
      turn: 0,
      mode,
      title: providerName("bluff"),
    });
    try {
      setPhase("arming");
      const signalError = (e) => fail(s, e);
      const event = (e) => s.archive?.event(e).catch(signalError);
      if (save) {
        s.archive = await openArchive("live");
        if (current.current !== s) return;
      }
      const options = new URLSearchParams({
        mode: mode === "bluff" ? "voice" : mode,
        role: "voice",
        lang,
        provider: prefs.voice,
        model: prefs.model,
      });
      const predict = async (f, signal) => {
        const time = performance.now();
        const result = (
          await api(
            "live?" + options,
            ["chatgpt", "openai"].includes(prefs.voice)
              ? sequence(f.packets)
              : await mosaic(f.packets),
            signal,
          )
        ).result;
        const modelMs = Math.round(performance.now() - time);
        if (signal.aborted) return;
        const unclear = /^[?？.\s]+$/.test(result);
        return { result, modelMs, unclear };
      };
      const deliver = ({ result, modelMs, unclear }, fragment) => {
        s.busy = Math.max(0, s.busy - 1);
        if (current.current !== s) return;
        const display = (now, length) => {
          if (current.current !== s) return;
          const latency = Math.max(0, Math.round(now - fragment.end));
          const line = {
            id: fragment.id,
            text: result,
            ms: unclear ? null : latency,
          };
          s.captionId = fragment.id;
          clearTimeout(s.clear);
          s.caption = result;
          s.at = now;
          s.expires = now + Math.max(1800, length || 0);
          event({
            type: unclear ? "unclear" : "speech",
            source: providerName("voice"),
            segment: fragment.id,
            text: result,
            modelMs,
            latencyMs: line.ms,
            start: Math.round(now - s.start),
            end: Math.round(now + (length || 0) - s.start),
          });
          show((last) => ({
            ...last,
            caption: result,
            at: now,
            lines: [line, ...last.lines].slice(0, 3),
            state: unclear ? "unclear" : "speaking",
          }));
          s.clear = setTimeout(
            () =>
              update({ caption: "", state: s.busy ? "thinking" : "listening" }),
            Math.max(1800, length || 0),
          );
        };
        display(performance.now(), unclear ? 0 : 1900);
      };
      s.busy = 0;
      const roleError = (other, role) => (e) => {
        if (current.current !== s) return;
        if (!other || other.control.signal.aborted) return signalError(e);
        // A failed provider never changes which service receives future frames.
        s.busy = 0;
        update({ partial: role, state: "listening" });
        event({ type: "error", role, reason: e.message });
        error(e.message);
      };
      if (captions)
        s.pipeline = new Pipeline(predict, deliver, (e) =>
          roleError(s.bets, "voice")(e),
        );
      {
        const query = new URLSearchParams({
          mode,
          lang,
          role: "bluff",
          provider: prefs.bluff,
          model: prefs.model,
        });
        s.bets = new Pipeline(
          async (f, signal) => {
            const data = await mosaic(f.packets, "bluff");
            return await api("live?" + query, data, signal);
          },
          ({ result, source }, f) => {
            if (current.current !== s) return;
            s.busy = Math.max(0, s.busy - 1);
            const now = performance.now();
            const text =
              result === "bluff" ? "Bluff" : lang === "fr" ? "Vérité" : "Truth";
            const bet = {
              id: f.id,
              text,
              source,
              result,
              ms: Math.round(now - f.end),
            };
            s.bet = bet;
            s.betExpiry = now + 2650;
            clearTimeout(s.betClear);
            s.betClear = setTimeout(() => update({ bet: null }), 2650);
            event({
              type: "bet",
              text,
              segment: f.id,
              source,
              latencyMs: bet.ms,
              start: Math.round(now - s.start),
              end: Math.round(now - s.start + 2650),
            });
            show((prev) => ({
              ...prev,
              bet,
              latest: bet,
              state: !s.busy && !s.caption ? "listening" : prev.state,
            }));
          },
          (e) => roleError(s.pipeline, "bluff")(e),
        );
      }
      if (current.current !== s) return;
      s.start = performance.now();
      if (s.archive) {
        s.stopFilm = liveFilm(
          s.archive,
          stream,
          view.current,
          s,
          flip,
          signalError,
        );
        event({
          type: "start",
          mode,
          source: s.title,
          lang,
          audio: false,
        });
      }
      setPhase("live");
      update({ state: "listening" });
      s.timer = setInterval(() => setElapsed(performance.now() - s.start), 90);
    } catch (e) {
      fail(s, e);
    }
  }
  sensor.current = (video, overlay, points, now, failed = false) => {
    Object.assign(view.current, { video, overlay, failed });
    const s = current.current;
    if (!s) return;
    if (failed) return void end("tracking");
    if (!running) return;
    const b = mouth(points, video.videoWidth, video.videoHeight);
    s.levels.push(b?.features[0] || 0);
    if (s.levels.length > 76) s.levels.shift();
    const f = s.gate.feed(
      now,
      b?.features,
      b
        ? {
            voice:
              s.pipeline && !s.pipeline.control.signal.aborted
                ? crop(video, b)
                : null,
            bluff:
              s.bets && !s.bets.control.signal.aborted
                ? faceCrop(video, points)
                : null,
          }
        : null,
    );
    if (!f) {
      if (now > s.expires) s.caption = "";
      if (!s.caption && s.gate.active.length > 0 && status.state !== "reading")
        update({ state: "reading" });
      else if (!s.gate.active.length && status.state === "reading")
        update({
          state: s.busy ? "thinking" : "listening",
        });
      return;
    }
    f.id = ++s.turn;
    for (const [role, pipe] of [
      ["voice", s.pipeline],
      ["bluff", s.bets],
    ]) {
      if (!pipe || pipe.control.signal.aborted) continue;
      s.busy++;
      if (pipe.add(f)) {
        s.busy--;
        show((last) => ({ ...last, skipped: last.skipped + 1 }));
        s.archive
          ?.event({ type: "skipped", role, at: Math.round(now - s.start) })
          .catch((e) => fail(s, e));
      }
    }
    if (!s.caption) update({ state: "thinking" });
  };
  return {
    mode,
    direct,
    ready,
    captions,
    status,
    running,
    sensor,
    change,
    start,
    end,
    canCaption: directProviders.includes(prefs.voice),
  };
}
export function Switch({ d, busy, t }) {
  return (
    <div className="modeSwitch" role="group" aria-label={t("Format", "Format")}>
      <button
        disabled={busy}
        aria-pressed={!d.direct}
        onClick={() => d.change("take")}
      >
        <Clapperboard />
        {t("Prise", "Take")}
      </button>
      <button
        disabled={busy}
        aria-pressed={d.direct}
        onClick={() => d.change("direct")}
      >
        <Radio />
        {t("Direct", "Live")}
      </button>
    </div>
  );
}
export function DirectPanel({ d, t, busy, phase, set }) {
  const { state, lines, skipped } = d.status;
  const labels = {
    standby: t("Direct en veille", "Live standby"),
    reading: t("Mouvement détecté", "Motion detected"),
    listening: t("En attente de mouvement", "Waiting for movement"),
    thinking: t("Lecture en cours", "Reading lips"),
    speaking:
      d.mode === "bluff"
        ? t("Sous-titres", "Subtitles")
        : t("Voix de synthèse", "Synthesized voice"),
    unclear: t("Phrase illisible", "Unclear phrase"),
  };
  return (
    <div className="directPanel">
      {!busy && d.canCaption && (
        <label className="liveToggle">
          <input
            role="switch"
            type="checkbox"
            checked={d.captions}
            onChange={(e) => set({ liveCaptions: e.target.checked })}
          />
          {t("Sous-titres IA", "AI captions")}
        </label>
      )}
      <div className="directState">
        <i className={"dot " + (busy ? "pulseDot" : "")} />
        {phase === "saving"
          ? t("Export en cours…", "Exporting…")
          : phase === "arming"
            ? t("Préparation…", "Preparing…")
            : labels[state]}
      </div>

      {d.status.latest && (
        <div className={"lastBet " + d.status.latest.result}>
          <span className="caps">
            {t("Pari", "Bet")} #{d.status.latest.id}
          </span>
          <b>{d.status.latest.text}</b>
          <small>{d.status.latest.ms} ms</small>
        </div>
      )}
      {d.status.partial && (
        <p className="warn">
          {d.status.partial === "voice"
            ? t("Sous-titres indisponibles", "Subtitles unavailable")
            : t("Paris indisponibles", "Bets unavailable")}
        </p>
      )}
      {!!lines.length && (
        <div className="lines" aria-live="polite">
          {lines.map((s, i) => (
            <div key={i}>
              <b>
                <em>#{s.id} </em>
                {s.text}
              </b>
              {s.ms !== null && <small>{s.ms} ms</small>}
            </div>
          ))}
        </div>
      )}
      {!busy && (
        <p>
          {!d.ready
            ? t("Choisis une IA pour le bluff.", "Choose a bluff model.")
            : d.captions
              ? t(
                  "Un envoi du visage pour le pari et un autre de la bouche pour les sous-titres. Chaque envoi utilise du quota.",
                  "Face images for guesses and mouth images for captions use separate requests.",
                )
              : t(
                  "À chaque réponse, le modèle reçoit une série d’images du visage, sans son.",
                  "Each answer sends silent face images to the model.",
                )}
        </p>
      )}
      {skipped > 0 && (
        <p>
          {t("Fragments ignorés", "Skipped fragments")} · {skipped}
        </p>
      )}
      <span className="caps">
        <MicOff />
        {t("Micro coupé", "Mic off")}
      </span>
    </div>
  );
}
