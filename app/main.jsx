import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  History,
  SlidersHorizontal,
  Video,
  VideoOff,
  Upload,
  Download,
  Radio,
  Clapperboard,
  MicOff,
  ArrowRight,
  LoaderCircle,
  X,
  HardDrive,
  Info,
  Check,
  RotateCcw,
  Activity,
} from "lucide-react";
import { Monitor } from "./Monitor.jsx";
import { BetDetails, Signals } from "./Signals.jsx";
import { Meter, FaceWindow } from "./face.mjs";
import { Calibration, trace, outcome as choice, guidance } from "./profile.mjs";
import { faceCrop, mosaic, comparison } from "./motion.mjs";
import { liveFilm } from "./production.js";
import {
  api,
  cameraTarget,
  download,
  message,
  openArchive,
  record,
  saveTake,
  playground,
} from "./client.js";

const localLang =
  new URLSearchParams(location.search).get("lang") || navigator.language;
const stopTracks = (s) => s?.getTracks().forEach((track) => track.stop());
const fmt = (n) => String(n).padStart(2, "0");
const label = (id, t) =>
  ({
    manual: t("Sans modèle", "No model"),
    google: "Gemini Decision 2 · Cloud",
    gemini: "Gemini Decision 2",
    custom: t("Modèle personnalisé", "Custom model"),
  })[id];
const summarize = (r) =>
  r
    ? {
        levels: r.levels,
        blinks: r.blinks,
        tilt: r.tilt,
        landmarks: r.landmarks,
        channels: r.channels,
      }
    : null;
function Dialog({ title, close, children }) {
  const ref = useRef();
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="sheet">
        <div className="split">
          <h2>{title}</h2>
          <button className="icon" aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
function App() {
  const [lang, language] = useState(localLang.startsWith("fr") ? "fr" : "en"),
    t = (fr, en) => (lang === "fr" ? fr : en);
  const [config, configure] = useState(null),
    [provider, select] = useState("manual"),
    [save, autosave] = useState(false);
  const [phase, setPhase] = useState("idle"),
    [live, kind] = useState(true),
    [stream, setStream] = useState(null),
    [clip, setClip] = useState(null),
    [time, setTime] = useState(0);
  const [guide, setGuide] = useState(null),
    [focus, setFocus] = useState(false),
    [flip, setFlip] = useState(true),
    [reading, setReading] = useState(null);
  const [bets, setBets] = useState([]),
    [bet, setBet] = useState(null),
    [pending, setPending] = useState(false),
    [error, warn] = useState(""),
    [saved, savedTo] = useState("");
  const [dialog, show] = useState(""),
    [cameras, devices] = useState([]),
    [device, choose] = useState("");
  const [projects, setProjects] = useState(null);
  const session = useRef(),
    cam = useRef(),
    sensor = useRef(),
    view = useRef({}),
    meter = useRef(new Meter()),
    id = useRef(0),
    input = useRef(),
    url = useRef(),
    archive = useRef(),
    controls = useRef({});
  const busy = ["opening", "saving", "processing"].includes(phase),
    active = ["live", "record"].includes(phase),
    locked = active || busy;
  const calibrated = live && ["google", "gemini"].includes(provider);
  const graded = bets.filter((b) => b.actual && b.result !== "uncertain"),
    wins = graded.filter((b) => b.actual === b.result).length;
  const updateCameras = () =>
    navigator.mediaDevices
      ?.enumerateDevices()
      .then((list) =>
        devices(list.filter((d) => d.kind === "videoinput" && d.deviceId)),
      )
      .catch(() => {});
  function report(e) {
    warn(
      e?.name && e.name !== "Error" && e.name !== "TypeError"
        ? e.name
        : e?.message || "service",
    );
  }
  function phaseText() {
    return {
      opening: t("Ouverture…", "Starting…"),
      saving: t("Sauvegarde…", "Saving…"),
      processing: t("Analyse…", "Analyzing…"),
    }[phase];
  }
  useEffect(() => {
    api("status")
      .then((data) => {
        configure(data);
        select(data.enabled[0]);
        autosave(data.saveDefault);
      })
      .catch(report);
    const beat = setInterval(
      () => api("status").catch(() => warn("service")),
      45000,
    );
    const tick = setInterval(() => {
      const s = session.current;
      if (s?.start && !s.ending) setTime(performance.now() - s.start);
    }, 200);
    const key = (e) => {
      if (
        document.querySelector("dialog[open]") ||
        e.repeat ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey
      )
        return;
      if (e.code === "Escape") {
        setFocus(false);
        if (session.current?.live) controls.current.end();
      }
      if (
        e.code === "Space" &&
        !e.target.closest("button,select,input,a,video")
      ) {
        e.preventDefault();
        controls.current.go();
      }
    };
    const guard = (e) => {
      if (session.current) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    const hidden = () => {
      if (document.hidden && session.current?.live) controls.current.end();
      else if (document.hidden && !session.current && cam.current)
        closeCamera();
    };
    document.addEventListener("visibilitychange", hidden);
    const leave = () => {
      session.current?.abort.abort();
      stopTracks(cam.current);
    };
    window.addEventListener("keydown", key);
    window.addEventListener("beforeunload", guard);
    window.addEventListener("pagehide", leave);
    return () => {
      clearInterval(beat);
      clearInterval(tick);
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("keydown", key);
      window.removeEventListener("beforeunload", guard);
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  function resetMeter() {
    meter.current.reset();
    setReading(null);
  }
  function closeCamera() {
    const old = cam.current;
    cam.current = null;
    stopTracks(old);
    setStream(null);
    resetMeter();
  }
  function clearRound() {
    setGuide(null);
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = null;
    archive.current = null;
    setClip(null);
    setTime(0);
    setBet(null);
    setPending(false);
    savedTo("");
    warn("");
    resetMeter();
  }
  function switchKind(next) {
    if (locked || next === live) return;
    closeCamera();
    clearRound();
    kind(next);
    setPhase("idle");
  }
  async function camera() {
    if (cam.current?.active) return cam.current;
    if (!navigator.mediaDevices?.getUserMedia) throw Error("camera");
    const video = cameraTarget(live, save, navigator.platform);
    if (device) video.deviceId = { exact: device };
    const feed = await navigator.mediaDevices.getUserMedia({
      video,
      audio: false,
    });
    cam.current = feed;
    setStream(feed);
    updateCameras();
    feed.getVideoTracks()[0].onended = () => {
      if (cam.current !== feed) return;
      if (session.current) controls.current.end(Error("recording"));
      else {
        closeCamera();
        warn("camera");
      }
    };
    return feed;
  }
  async function preview() {
    if (cam.current) return closeCamera();
    clearRound();
    setPhase("opening");
    try {
      await camera();
    } catch (e) {
      report(e);
    } finally {
      setPhase("idle");
    }
  }
  function addBet(data, s, now, snapshot) {
    const item = {
      ...data,
      id: ++id.current,
      text: choice(data.result, t),
      ms: Math.max(0, Math.round(now - s.request)),
      observed: summarize(snapshot),
    };
    setBet(item);
    setBets((old) => [item, ...old]);
    s.bet = item;
    s.at = now;
    s.betExpiry = now + 3000;
    const start = s.live ? Math.max(0, Math.round(now - s.start)) : 0;
    const duration = s.live
      ? 3000
      : Math.round((view.current.video?.duration || s.duration || 1) * 1000);
    s.archive
      ?.event({ type: "bet", ...item, start, end: start + duration })
      .catch(() => warn("archive"));
  }
  function query(s, body, order) {
    s.request = performance.now();
    setPending(true);
    const path = s.live ? "live" : "predict";
    return api(
      path +
        "?" +
        new URLSearchParams({
          mode: "bluff",
          role: "bluff",
          lang,
          provider,
          ...(order ? { compare: order } : {}),
        }),
      body,
      s.abort.signal,
    );
  }
  async function liveBet(s, packets, snapshot) {
    s.pending = true;
    try {
      let body, order;
      if (s.calibration) {
        // Swap the positions between bets so a fixed row preference
        // does not systematically favour the same outcome.
        const refs = s.calibration.refs;
        order = s.round++ % 2 === 0 ? "ab" : "ba";
        const rows = [
          ...(order === "ab" ? refs : refs.slice().reverse()),
          packets,
        ];
        const image = await comparison(rows);
        const base64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(Error("media"));
          reader.onload = () => resolve(reader.result.split(",")[1]);
          reader.readAsDataURL(image);
        });
        body = JSON.stringify({ image: base64, traces: rows.map(trace) });
      } else body = await mosaic(packets);
      if (s !== session.current || s.ending || s.generation !== s.submitted)
        return;
      const response = await query(s, body, order);
      if (s !== session.current || s.ending || s.generation !== s.submitted)
        return;
      s.guide = null;
      setGuide(null);
      addBet(response, s, performance.now(), snapshot);
    } catch (e) {
      if (session.current === s && !s.ending) {
        s.suspended = true;
        report(e);
      }
    } finally {
      s.pending = false;
      if (session.current === s) setPending(false);
    }
  }
  sensor.current = (el, points, now, sample, failed) => {
    const r = meter.current.add(sample, now);
    if (r !== undefined) setReading(r);
    const s = session.current;
    if (failed) {
      if (s?.live && !s.ending) controls.current.end(Error("tracking"));
      else warn("tracking");
      return;
    }
    if (!s || s.ending || !s.start) return;
    if (r !== undefined) s.reading = r;
    if (!s.live || provider === "manual" || s.suspended) return;
    if (!sample) {
      if (s.tracked) {
        s.generation++;
        s.tracked = false;
        s.bet = null;
        setBet(null);
      }
      s.window.clear();
      s.calibration?.reset();
      s.guide = null;
      setGuide(null);
      return;
    }
    s.tracked = true;
    const frame = faceCrop(el, points);
    if (s.calibration && s.calibration.refs.length < 2) {
      const c = s.calibration;
      c.add(now, frame, sample);
      const step = c.refs.length;
      const g = { step, progress: c.progress, text: guidance(step, t) };
      s.guide = g;
      if (r !== undefined || step === 2) setGuide(g);
      return;
    }
    const run = s.window.add(now, frame, sample, s.pending);
    if (run) {
      s.submitted = s.generation;
      liveBet(s, run.packets, s.reading);
    }
  };
  function newSession(isLive) {
    const s = {
      live: isLive,
      abort: new AbortController(),
      window: new FaceWindow(isLive && calibrated),
      calibration: isLive && calibrated ? new Calibration() : null,
      round: 0,
      title: label(provider, t),
      lang,
      generation: 0,
    };
    session.current = s;
    return s;
  }
  async function start() {
    if (!config || locked || session.current) return;
    clearRound();
    setPhase("opening");
    const s = newSession(live);
    try {
      const feed = await camera();
      if (session.current !== s || s.ending) {
        closeCamera();
        return;
      }
      if (live && save) s.archive = await openArchive("live");
      if (session.current !== s || s.ending) return;
      archive.current = s.archive;
      s.start = performance.now();
      if (live) {
        if (save)
          s.stopFilm = liveFilm(
            s.archive,
            feed,
            view.current,
            s,
            () => controls.current.flip,
            (e) => controls.current.end(e),
          );
        setPhase("live");
      } else {
        s.rec = record(
          feed,
          (b) => processTake(s, b),
          () => fail(s, Error("recording")),
        );
        s.timer = setTimeout(() => controls.current.end(), 14900);
        setPhase("record");
      }
    } catch (e) {
      fail(s, e);
    }
  }
  function fail(s, e) {
    if (session.current !== s) return;
    s.abort.abort();
    clearTimeout(s.timer);
    session.current = null;
    closeCamera();
    setPending(false);
    setPhase("idle");
    report(e);
  }
  async function end(e) {
    const s = session.current;
    if (!s || s.ending) return;
    s.ending = true;
    setGuide(null);
    clearTimeout(s.timer);
    setPending(false);
    if (s.start) setTime(performance.now() - s.start);
    if (!s.live && s.rec?.state === "recording") {
      if (e) report(e);
      setPhase("processing");
      s.rec.stop();
      return;
    }
    s.abort.abort();
    setPhase("saving");
    try {
      const done = s.stopFilm?.();
      closeCamera();
      await done;
      if (s.archive && s.stopFilm) savedTo(s.archive.name);
    } catch (err) {
      report(err);
    } finally {
      if (e) report(e);
      session.current = null;
      setPhase("idle");
      setFocus(false);
    }
  }
  async function analyze(s, body) {
    if (provider === "manual") return;
    try {
      const result = await query(s, body);
      if (session.current === s)
        addBet(result, s, performance.now(), s.reading);
    } catch (e) {
      report(e);
    }
  }
  async function processTake(s, body) {
    if (session.current !== s) return;
    if (s.start) s.duration = (performance.now() - s.start) / 1000;
    clearTimeout(s.timer);
    s.ending = true;
    closeCamera();
    setPhase("processing");
    try {
      if (body.size > 80 * 1024 * 1024) throw Error("length");
      const muted = await api("mute", body, s.abort.signal);
      url.current = URL.createObjectURL(muted);
      setClip(url.current);
      if (save)
        try {
          const ext = body.type.includes("webm")
            ? "webm"
            : body.type.includes("quicktime")
              ? "mov"
              : "mp4";
          s.archive = await saveTake(
            { mode: "bluff", number: id.current + 1, ext },
            body,
            muted,
          );
          archive.current = s.archive;
          savedTo(s.archive.name);
        } catch (e) {
          report(e);
        }
      await analyze(s, muted);
    } catch (e) {
      report(e);
    } finally {
      session.current = null;
      setPhase("idle");
      setPending(false);
    }
  }
  async function retry() {
    if (session.current || !clip) return;
    warn("");
    setPhase("processing");
    const s = newSession(false);
    s.archive = archive.current;
    s.reading = reading;
    try {
      await analyze(s, await (await fetch(clip)).blob());
    } catch (e) {
      report(e);
    } finally {
      session.current = null;
      setPending(false);
      setPhase("idle");
    }
  }
  function grade(b, actual) {
    const patch = (item) => (item?.id === b.id ? { ...item, actual } : item);
    setBet(patch);
    setBets((old) => old.map(patch));
    if (bet?.id === b.id)
      archive.current
        ?.event({ type: "reveal", id: b.id, actual })
        .catch(() => warn("archive"));
  }
  function go() {
    if (busy || !config) return;
    if (active) return end();
    if (clip) {
      clearRound();
      return;
    }
    start();
  }
  controls.current = { go, end, flip };
  function settings() {
    show("settings");
    updateCameras();
  }
  function source(next) {
    if (locked) return;
    select(next);
    warn("");
    setBet(null);
  }
  function grades(b) {
    if (b.result === "uncertain") return null;
    return (
      <div className="grades">
        <span>{t("En réalité", "Actual")}</span>
        {["truth", "bluff"].map((r) => (
          <button
            key={r}
            aria-pressed={b.actual === r}
            onClick={() => grade(b, r)}
          >
            {b.actual === r && <Check />}
            {choice(r, t)}
          </button>
        ))}
      </div>
    );
  }
  const manual = provider === "manual";
  const ready = !!stream || !!clip;
  const noBet =
    guide && guide.step < 2
      ? t("Calibrage", "Calibration") + " " + (guide.step + 1) + "/2"
      : manual
        ? t("Suivi local", "Local tracking")
        : pending
          ? t("Analyse…", "Analyzing…")
          : phase === "live"
            ? reading
              ? t("Observation", "Watching")
              : t("En attente", "Waiting")
            : t("En attente", "Standby");
  return (
    <div className={"app " + (focus ? "focus" : "")}>
      <header>
        <div className="wrap">
          <div className="brand">
            <img src="/logo.svg" alt="" />
            Blufflens
          </div>
          <nav aria-label={t("Capture", "Capture")}>
            <button
              disabled={locked}
              aria-pressed={live}
              onClick={() => switchKind(true)}
            >
              <Radio />
              {t("Direct", "Live")}
            </button>
            <button
              disabled={locked}
              aria-pressed={!live}
              onClick={() => switchKind(false)}
            >
              <Clapperboard />
              {t("Prise", "Clip")}
            </button>
          </nav>
          <div className="tools">
            <button
              className="icon lang"
              disabled={locked}
              onClick={() => language(lang === "fr" ? "en" : "fr")}
            >
              {lang.toUpperCase()}
            </button>
            <button
              className={"icon " + (bets.length ? "dot" : "")}
              title={t("Historique", "History")}
              onClick={() => show("history")}
            >
              <History />
            </button>
            <button
              className="icon"
              title={t("Réglages", "Settings")}
              onClick={settings}
            >
              <SlidersHorizontal />
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        <div className="studio">
          <Monitor
            {...{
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
              active,
            }}
            bet={ready && (!stream || active) ? bet : null}
          />
          {error && (
            <div className="notice" role="alert">
              {message(error, t)}
              {session.current?.suspended && (
                <button
                  onClick={() => {
                    session.current.suspended = false;
                    session.current.window = new FaceWindow(
                      !!session.current.calibration,
                    );
                    warn("");
                  }}
                >
                  {t("Relancer", "Retry")}
                </button>
              )}
              <button
                aria-label="Close"
                onClick={() => {
                  if (session.current?.suspended) end();
                  warn("");
                }}
              >
                <X />
              </button>
            </div>
          )}
          <div className="controls">
            {clip && (
              <button
                className="secondary"
                onClick={() =>
                  download(clip, "blufflens-" + Date.now() + ".mp4")
                }
              >
                <Download />
                MP4
              </button>
            )}
            <button
              className={"primary " + (active ? "stop" : "")}
              disabled={busy || !config}
              onClick={go}
            >
              {busy ? (
                <LoaderCircle className="spin" />
              ) : clip ? (
                <ArrowRight />
              ) : (
                <i />
              )}
              {busy
                ? phaseText()
                : active
                  ? live
                    ? t("Arrêter le direct", "End live")
                    : t("Terminer la prise", "Finish clip")
                  : clip
                    ? t("Nouvelle prise", "New clip")
                    : live
                      ? t("Lancer le direct", "Start live")
                      : t("Enregistrer", "Record")}
              {!busy && !clip && <kbd>{t("Espace", "Space")}</kbd>}
            </button>
            {!active && !clip && (
              <button
                className="icon secondary"
                disabled={busy}
                title={
                  stream
                    ? t("Couper la caméra", "Close camera")
                    : t("Aperçu caméra", "Camera preview")
                }
                onClick={preview}
              >
                {stream ? <VideoOff /> : <Video />}
              </button>
            )}
            {!live && !clip && !locked && (
              <>
                <button
                  className="icon secondary"
                  title={t("Importer une vidéo", "Import video")}
                  onClick={() => input.current.click()}
                >
                  <Upload />
                </button>
                <input
                  hidden
                  type="file"
                  ref={input}
                  accept=".mov,.mp4,.webm,video/mp4,video/webm,video/quicktime"
                  onChange={(e) => {
                    const file = e.target.files[0];
                    e.target.value = "";
                    if (file && !session.current) {
                      clearRound();
                      processTake(newSession(false), file);
                    }
                  }}
                />
              </>
            )}
            {clip && !busy && !manual && !bet && (
              <button className="secondary" onClick={retry}>
                <RotateCcw />
                {t("Analyser", "Analyze")}
              </button>
            )}
          </div>
          <div className="under">
            {live
              ? manual
                ? t(
                    "Aperçu local des mouvements. Connecte Gemini dans les réglages pour les paris.",
                    "Local movement preview. Connect Gemini in settings for bets.",
                  )
                : calibrated
                  ? t(
                      "Deux exemples de 3 s, puis joue librement. Micro coupé.",
                      "Two 3-second examples, then play freely. Mic off.",
                    )
                  : t(
                      "Garde ton visage dans le cadre. Tu peux rester silencieux.",
                      "Keep your face in frame. You can stay silent.",
                    )
              : t(
                  "15 s maximum · MP4, MOV ou WebM",
                  "15 s max · MP4, MOV or WebM",
                )}
          </div>
        </div>
        <aside>
          <div className="split heading">
            <h1>{t("Détecteur de bluff", "Bluff detector")}</h1>
            <button
              className="icon"
              title={t("Comment ça marche ?", "How does it work?")}
              onClick={() => show("info")}
            >
              <Info />
            </button>
          </div>
          <button className="source" onClick={settings}>
            <i className={config && !manual ? "green" : ""} />
            {config ? label(provider, t) : "…"}
            <SlidersHorizontal />
          </button>
          <section className={"verdict " + (bet?.result || "")}>
            <div className="split caps">
              <span>
                <Activity />
                {t("Dernier pari", "Latest bet")}
              </span>
              <span>
                {pending ? (
                  <LoaderCircle className="spin" />
                ) : bet ? (
                  "#" + fmt(bet.id) + " · " + bet.ms + " ms"
                ) : (
                  "—"
                )}
              </span>
            </div>
            <div className="outcome" aria-live="polite" key={bet?.id || 0}>
              {bet ? choice(bet.result, t) : noBet}
            </div>
            {bet ? (
              <>
                <BetDetails stats={bet} t={t} />
                {grades(bet)}
              </>
            ) : (
              <p>
                {manual
                  ? t(
                      "Connecte Gemini pour obtenir un pari.",
                      "Connect Gemini to get a bet.",
                    )
                  : calibrated
                    ? guide?.step < 2
                      ? guide.text
                      : t(
                          "Gemini compare tes mouvements à tes deux exemples, une vérité et un bluff.",
                          "Gemini compares your movements to your two examples, a truth and a bluff.",
                        )
                    : live
                      ? t(
                          "Gemini mise sur bluff ou vérité à partir des mouvements du visage.",
                          "Gemini bets on truth or bluff using facial movement.",
                        )
                      : t(
                          "Un pari sur ta prise, après retrait du son.",
                          "One bet on your clip, after audio removal.",
                        )}
              </p>
            )}
          </section>
          <Signals reading={reading} t={t} />
          <button className="score split" onClick={() => show("history")}>
            <span>
              <History />
              {bets.length}{" "}
              {t(
                bets.length === 1 ? "pari" : "paris",
                bets.length === 1 ? "bet" : "bets",
              )}
            </span>
            <span>
              {graded.length
                ? wins + "/" + graded.length + " " + t("réussis", "correct")
                : t("Historique", "History")}{" "}
              <ArrowRight />
            </span>
          </button>
        </aside>
      </main>
      <footer className="wrap">
        <span title={saved}>
          <HardDrive />
          {save
            ? (saved
                ? t("Sauvegardé", "Saved")
                : t("Sauvegarde auto", "Auto-save")) +
              " · ~/" +
              (config?.movieDir || "Videos") +
              "/Blufflens"
            : t("Sauvegarde désactivée", "Auto-save off")}
        </span>
        <button onClick={() => show("info")}>
          {t(
            "Un jeu, pas une preuve de mensonge.",
            "A game, not proof of deception.",
          )}
        </button>
        <span>
          <MicOff />
          {t("Micro coupé", "Mic off")}
        </span>
      </footer>
      {dialog && (
        <Dialog
          title={
            {
              settings: t("Réglages", "Settings"),
              history: t("Historique", "History"),
              info: t("Lire le tableau", "Reading the panel"),
            }[dialog]
          }
          close={() => show("")}
        >
          {dialog === "settings" && (
            <>
              <label>
                {t("Source des paris", "Bet source")}
                <select
                  value={provider}
                  disabled={locked}
                  onChange={(e) => source(e.target.value)}
                >
                  {config?.enabled.map((k) => (
                    <option key={k} value={k}>
                      {label(k, t)}
                    </option>
                  ))}
                </select>
              </label>
              <p>
                {manual
                  ? t(
                      "Le suivi reste local. Lance l’app avec BLUFFLENS_GEMINI_KEY ou sélectionne un projet Google déjà configuré.",
                      "Tracking stays local. Launch with BLUFFLENS_GEMINI_KEY or select an existing Google project.",
                    )
                  : t(
                      "L’analyse démarre à l’enregistrement ou à l’import. En direct, Gemini reçoit des images du visage et des mesures de tes deux exemples et de chaque essai. En mode Prise, il reçoit la vidéo muette. Chaque pari utilise une requête.",
                      "Analysis starts on recording or import. Gemini receives facial crops and measurements of both examples and each new attempt in Live, or the silent video in Clip. Each bet uses one request.",
                    )}
              </p>
              {manual && (
                <>
                  <a href={playground} target="_blank" rel="noreferrer">
                    Gemini Decision 2 ↗
                  </a>
                  <button
                    disabled={locked}
                    className="secondary"
                    onClick={async () => {
                      try {
                        setProjects((await api("google-projects")).projects);
                      } catch {
                        setProjects([]);
                      }
                    }}
                  >
                    {t("Projets Google locaux", "Local Google projects")}
                  </button>
                  {projects?.length === 0 && (
                    <p>
                      {t(
                        "Aucun projet disponible via gcloud.",
                        "No project available through gcloud.",
                      )}
                    </p>
                  )}
                  {projects?.map((p) => (
                    <button
                      key={p}
                      className="secondary"
                      disabled={locked}
                      onClick={async () => {
                        try {
                          configure(
                            await api(
                              "google-project?id=" + encodeURIComponent(p),
                            ),
                          );
                          source("google");
                        } catch (e) {
                          report(e);
                          show("");
                        }
                      }}
                    >
                      {p}
                    </button>
                  ))}
                </>
              )}
              <label>
                {t("Caméra", "Camera")}
                <select
                  disabled={locked}
                  value={device}
                  onChange={(e) => {
                    closeCamera();
                    choose(e.target.value);
                  }}
                >
                  <option value="">{t("Par défaut", "Default")}</option>
                  {cameras.map((d, i) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || "Camera " + (i + 1)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={save}
                  disabled={locked}
                  onChange={(e) => {
                    if (stream) closeCamera();
                    autosave(e.target.checked);
                  }}
                />
                {t("Sauvegarde automatique", "Auto-save")}
              </label>
              <p>
                {t(
                  "Les directs et les prises restent sur cet ordinateur. La copie originale d’un fichier importé peut contenir du son.",
                  "Live recordings and takes are saved on this computer. Imported originals may contain audio.",
                )}
              </p>
            </>
          )}
          {dialog === "info" && (
            <>
              <p>
                {t(
                  "La caméra suit les points du visage sur ton appareil. Les six courbes affichent sur cinq secondes l’intensité estimée de plusieurs expressions, de 0 à 100. Elles ne mesurent pas directement les muscles.",
                  "Your device tracks facial points. Each five-second trace shows the strongest estimated expression in a region, from 0 to 100. These are not muscle measurements.",
                )}
              </p>
              <p>
                {t(
                  "Pour le direct avec Gemini, joue une vérité puis un bluff pendant trois secondes chacun. Gemini compare les images et les variations de ton visage à ces exemples A et B. Il refait un pari si ton expression change, au plus une fois toutes les trois secondes.",
                  "In Live, give Gemini two three-second examples, a truth and a bluff. It compares face crops and measured movements against the two examples labelled A and B. It bets on fresh movement at most every three seconds.",
                )}
              </p>
              <p>
                {t(
                  "La confiance indique le poids donné par Gemini à son choix. Sous 55 %, ou si les deux exemples se ressemblent trop, le pari reste indécis. Les écarts comparent les mesures à chaque exemple. Plus le chiffre est petit, plus le mouvement est proche. Aucun mouvement ne prouve un mensonge.",
                  "Confidence is the weight Gemini assigned to its choice. Below 55% or with indistinct references the game abstains. Smaller distances mean closer movement profiles. No movement proves deception.",
                )}
              </p>
              <p>
                {t(
                  "Indique si tu bluffais pour compter les bonnes réponses. Joue avec des personnes consentantes.",
                  "Reveal your actual answer to score each bet. Play with consenting participants.",
                )}
              </p>
            </>
          )}
          {dialog === "history" && (
            <>
              {!bets.length ? (
                <p>{t("Aucun pari pour le moment.", "No bets yet.")}</p>
              ) : (
                <>
                  <div className="split">
                    <span>
                      {wins} / {graded.length} {t("réussis", "correct")}
                    </span>
                    <button
                      className="secondary"
                      onClick={() => {
                        const u = URL.createObjectURL(
                          new Blob([JSON.stringify(bets, null, 2)], {
                            type: "application/json",
                          }),
                        );
                        download(u, "blufflens.json");
                        setTimeout(() => URL.revokeObjectURL(u), 15000);
                      }}
                    >
                      <Download />
                      JSON
                    </button>
                  </div>
                  {bets.map((b) => (
                    <section className={"log " + b.result} key={b.id}>
                      <div className="split">
                        <b>
                          #{fmt(b.id)} · {choice(b.result, t)}
                        </b>
                        <small>{b.ms} ms</small>
                      </div>
                      <BetDetails stats={b} t={t} />
                      {grades(b)}
                    </section>
                  ))}
                </>
              )}
            </>
          )}
        </Dialog>
      )}
    </div>
  );
}
createRoot(document.querySelector("#root")).render(<App />);
