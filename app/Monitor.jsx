import { outcome, percent } from "./profile.mjs";
import React, { useEffect, useRef, useState } from "react";
import {
  ScanFace,
  MicOff,
  Maximize,
  Minimize,
  FlipHorizontal2,
  Radio,
  Video,
  VideoOff,
} from "lucide-react";
import { faceOverlay } from "./faceOverlay.js";
import { measure } from "./face.mjs";
import { portrait, mark, tracking, edges } from "./mesh.js";

function Mask() {
  const canvas = useRef();
  useEffect(() => {
    let active = true;
    const el = canvas.current;
    portrait(el, () => active)
      .then((paint) => {
        if (!active) return;
        paint(-0.37);
        mark(el.getContext("2d"), { x: 550, y: 550, w: 790, h: 939 });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  return (
    <div className="idleArt" aria-hidden="true">
      <div className="axis"></div>
      <canvas className="mask" ref={canvas} width={1100} height={1100} />
      <div className="laser" />
    </div>
  );
}
export function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(s / 60), s % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}
export function Monitor({
  stream,
  clip,
  phase,
  t,
  time,
  flip,
  setFlip,
  focus,
  setFocus,
  sensor,
  view,
  lang,
  reading,
  guide,
  bet,
  active,
}) {
  const display = useRef({});
  display.current = { lang, flip };
  const video = useRef(),
    overlay = useRef(),
    [face, setFace] = useState("load");
  const trackingVideo = !!(stream || clip);
  useEffect(() => {
    if (!trackingVideo) return;
    const el = video.current,
      canvas = overlay.current,
      ctx = canvas.getContext("2d");
    Object.assign(view.current, { video: el, overlay: canvas });
    let disposed = false,
      engine,
      raf,
      last = -1,
      stamp = -100;
    setFace("load");
    if (stream) {
      el.srcObject = stream;
      el.play().catch(() => {});
    }
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const fail = () => {
      if (disposed) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      sensor.current(el, null, performance.now(), null, true);
      setFace("off");
    };
    const loop = (now) => {
      if (disposed) return;
      if (el.readyState >= 2 && now - stamp >= 31 && last !== el.currentTime) {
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
          const frame = engine.detectForVideo(el, now);
          const points = frame.faceLandmarks[0];
          const reading = measure(
            points,
            frame.faceBlendshapes?.[0]?.categories,
            el.videoWidth,
            el.videoHeight,
          );
          faceOverlay(
            ctx,
            points,
            edges,
            reading,
            !!stream && display.current.flip,
            display.current.lang,
            now,
            reduced.matches,
          );
          sensor.current(el, points, now, reading);
          setFace(reading ? "on" : "missing");
        } catch {
          fail();
          return;
        }
      }
      raf = requestAnimationFrame(loop);
    };
    tracking()
      .then((e) => {
        if (disposed) {
          e.close();
          return;
        }
        engine = e;
        raf = requestAnimationFrame(loop);
        if (clip) el.play().catch(() => {});
      })
      .catch(fail);
    return () => {
      disposed = true;
      engine?.close();
      cancelAnimationFrame(raf);
      if (stream) el.srcObject = null;
      if (view.current.video === el)
        Object.assign(view.current, { video: null, overlay: null });
    };
  }, [stream, clip, sensor, view, trackingVideo]);
  const mirrored = flip && !!stream;
  const visor = face === "on" && reading;
  return (
    <div className={"stage " + (clip ? "playback" : "")}>
      {trackingVideo ? (
        <>
          <video
            key={clip || "cam"}
            ref={video}
            muted
            playsInline
            controls={!!clip}
            src={clip || undefined}
            className={mirrored ? "mirror" : ""}
          />
          <canvas
            ref={overlay}
            className={"overlay " + (mirrored ? "mirror" : "")}
          />
        </>
      ) : (
        <Mask />
      )}
      <div className="stageTop">
        <span className={"tag " + (active ? "air" : "")}>
          {active ? (
            <i />
          ) : clip ? (
            <Video />
          ) : stream ? (
            <Radio />
          ) : (
            <VideoOff />
          )}
          {active
            ? phase === "live"
              ? t("En direct", "On air")
              : t("Prise", "Recording")
            : clip
              ? t("Relecture", "Playback")
              : stream
                ? t("Aperçu", "Preview")
                : t("Caméra éteinte", "Camera off")}
        </span>
        <span className="tag timer">
          <MicOff />
          {clip ? t("Sans son", "Muted") : clock(time)}
        </span>
      </div>
      {guide && visor && (
        <div
          className={"reveal guide step" + guide.step}
          key={"guide" + guide.step}
        >
          <small>
            {guide.step === 2 ? "✓" : "0" + (guide.step + 1) + " / 02"}
          </small>
          <b>{guide.text}</b>
          {guide.step !== 2 && (
            <i style={{ transform: "scaleX(" + guide.progress + ")" }} />
          )}
        </div>
      )}
      {bet && (
        <div className={"reveal " + bet.result} key={bet.id}>
          <small>#{String(bet.id).padStart(2, "0")}</small>
          <b>{outcome(bet.result, t)}</b>
          {bet.confidence != null && <span>{percent(bet.confidence, t)}</span>}
        </div>
      )}
      <div className="stageBottom">
        <span className={"tag " + (visor ? "linked" : "")}>
          <ScanFace />
          {!trackingVideo
            ? t("Suivi facial", "Face tracking")
            : visor
              ? reading.landmarks +
                " PTS · " +
                reading.channels +
                " " +
                t("canaux", "channels")
              : face === "off"
                ? t("Suivi indisponible", "Tracking unavailable")
                : face === "load"
                  ? t("Initialisation", "Starting")
                  : t("Cadre ton visage", "Center your face")}
        </span>
        <div className="tools">
          {stream && (
            <button
              title={t("Miroir", "Mirror")}
              aria-pressed={flip}
              onClick={() => setFlip(!flip)}
            >
              <FlipHorizontal2 />
            </button>
          )}
          <button
            title={
              focus
                ? t("Quitter le plein écran", "Exit focus")
                : t("Plein écran", "Focus view")
            }
            onClick={() => setFocus(!focus)}
          >
            {focus ? <Minimize /> : <Maximize />}
          </button>
        </div>
      </div>
    </div>
  );
}
