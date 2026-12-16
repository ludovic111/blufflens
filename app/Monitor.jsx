import React, { useEffect, useRef, useState } from "react";
import {
  ScanFace,
  MicOff,
  Maximize,
  Minimize,
  FlipHorizontal2,
  Video,
  VideoOff,
  AudioLines,
} from "lucide-react";
import { portrait, mark, tracking, landmarks } from "./mesh.js";

function Mask({ mode }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    let active = true;
    portrait(canvas, () => active)
      .then((paint) => {
        if (!active) return;
        const ctx = canvas.getContext("2d");
        const bounds = paint(-0.39);
        if (mode !== "bluff") mark(ctx, bounds);
        if (mode !== "voice")
          mark(
            ctx,
            {
              x: canvas.width * 0.52,
              y: canvas.height * 0.505,
              w: canvas.height * 0.701,
              h: canvas.height * 0.87,
            },
            mode === "bluff",
          );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [mode]);
  return (
    <canvas
      aria-hidden="true"
      className="mask"
      ref={ref}
      width="1100"
      height="1100"
    />
  );
}
export function Monitor({
  stream,
  take,
  phase,
  t,
  mode,
  time,
  trackingOn,
  flip,
  setFlip,
  focus,
  setFocus,
  withSound,
  showVideo,
  count,
}) {
  const video = useRef(null),
    overlay = useRef(null),
    [face, setFace] = useState("load");
  const live = !!stream && !take;
  const idle = !live && !take;
  const mirror = live && flip;
  useEffect(() => {
    if (live) {
      const el = video.current;
      el.srcObject = stream;
      el.play().catch(() => {});
      return () => {
        el.srcObject = null;
      };
    }
  }, [live, stream]);
  useEffect(() => {
    if (!live || !trackingOn) return;
    let disposed = false,
      engine,
      frame,
      last = -1,
      stamp = -100;
    setFace("load");
    const canvas = overlay.current,
      ctx = canvas.getContext("2d");
    const loop = (now) => {
      if (disposed) return;
      const el = video.current;
      if (!el) return;
      if (el.readyState >= 2 && now - stamp >= 65 && last !== el.currentTime) {
        last = el.currentTime;
        stamp = now;
        try {
          if (
            canvas.width !== el.videoWidth ||
            canvas.height !== el.videoHeight
          ) {
            canvas.width = el.videoWidth;
            canvas.height = el.videoHeight;
          }
          const points = engine.detectForVideo(el, now).faceLandmarks[0];
          landmarks(ctx, points, mode);
          setFace(points?.length ? "on" : "missing");
        } catch {
          setFace("off");
          return;
        }
      }
      frame = requestAnimationFrame(loop);
    };
    tracking()
      .then((e) => {
        if (disposed) {
          e.close();
          return;
        }
        engine = e;
        frame = requestAnimationFrame(loop);
      })
      .catch(() => {
        if (!disposed) setFace("off");
      });
    return () => {
      disposed = true;
      engine?.close();
      cancelAnimationFrame(frame);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [live, trackingOn, mode, stream]);
  const recording = phase === "record";
  const headline =
    take?.mode === "voice"
      ? take.voice
      : take?.mode === "duel" && take.reveal === 1
        ? {
            red: t("Rouge", "Red"),
            black: t("Noire", "Black"),
            "?": t("Illisible", "Unclear"),
          }[take.voice]
        : null;
  const verdict =
    take?.bluff === "bluff" ? t("il ment.", "bluff.") : t("vérité.", "truth.");
  const status = recording
    ? t("REC", "REC")
    : take
      ? withSound
        ? t("Original", "Original")
        : t("Copie muette", "Silent copy")
      : live
        ? t("En direct", "Live")
        : t("Caméra coupée", "Camera off");
  const faceState = {
    load: t("Initialisation", "Starting"),
    on: t("Visage détecté", "Face detected"),
    missing: t("Hors cadre", "Out of frame"),
    off: t("Suivi indisponible", "Tracking unavailable"),
  };
  const fullscreen = focus
    ? t("Réduire", "Exit focus")
    : t("Agrandir", "Focus");
  return (
    <div
      className={
        "monitor " + (idle ? "idle " : "") + (recording ? "is-recording" : "")
      }
    >
      {idle && (
        <>
          <Mask mode={mode} />
          <div className="scan" />
          <div className="ticks left" />
          <div className="ticks right" />
        </>
      )}
      {live && (
        <>
          <video
            className={mirror ? "mirror" : ""}
            ref={video}
            autoPlay
            muted
            playsInline
          />
          <canvas
            className={"overlay " + (mirror ? "mirror" : "")}
            ref={overlay}
          />
        </>
      )}
      {take && (
        <video
          key={withSound ? take.original : take.url}
          className="playback"
          src={withSound ? take.original : take.url}
          controls
          playsInline
          preload="auto"
          ref={showVideo}
        />
      )}
      <div className="hud">
        <div className="caps status">
          {recording ? (
            <i className="dot rec" />
          ) : idle ? (
            <VideoOff />
          ) : live ? (
            <Video />
          ) : withSound ? (
            <AudioLines />
          ) : (
            <MicOff />
          )}
          {status}
        </div>
        <div className="caps status">
          {take ? "#" + String(take.number).padStart(2, "0") : time}
        </div>
      </div>
      {take && take.reveal > 0 && !withSound && (
        <div
          key={take.reveal}
          className={"resultShow " + (!headline ? take.bluff : "")}
        >
          <span className="caps">
            {headline
              ? t("Lecture proposée", "Lip reading")
              : t("Pari de l’IA", "AI guess")}
          </span>
          <strong>{headline || verdict}</strong>
        </div>
      )}
      {!take && (
        <div className="rails">
          <i />
          <i />
          <i />
          <i />
        </div>
      )}
      {!take && (
        <div className="hud low">
          <div className="caps status">
            {live && trackingOn ? (
              <>
                <ScanFace />
                {faceState[face]}
              </>
            ) : (
              <>
                <MicOff />
                {t("Analyse sans son", "Silent analysis")}
              </>
            )}
          </div>
          <div className="actions">
            {live && (
              <button
                className="icon shade"
                title={t("Miroir", "Mirror")}
                disabled={phase !== "idle"}
                onClick={() => setFlip(!flip)}
              >
                <FlipHorizontal2 />
              </button>
            )}
            <button
              className="icon shade"
              title={fullscreen}
              onClick={() => setFocus(!focus)}
            >
              {focus ? <Minimize /> : <Maximize />}
            </button>
          </div>
        </div>
      )}
      {phase === "count" && (
        <div className="count" key={count}>
          {count}
        </div>
      )}
      {["prepare", "opening", "analysis"].includes(phase) && (
        <div className="busy">
          <div className="sweep" />
          <div className="caps">
            {phase === "analysis"
              ? t("Analyse en cours", "Analyzing")
              : phase === "opening"
                ? t("Accès à la caméra", "Opening camera")
                : t("Suppression du son", "Removing audio")}
          </div>
        </div>
      )}
    </div>
  );
}
