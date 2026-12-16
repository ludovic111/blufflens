import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowRight,
  Keyboard,
  Video,
  VideoOff,
  MicOff,
  Settings2,
  Download,
  History,
  RotateCcw,
  CircleHelp,
  Volume2,
  Upload,
  X,
  Square,
  ChevronRight,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { finishTake } from "./auto.js";
import { Gate, mouth } from "./motion.mjs";
import { inspect } from "./inspect.js";
import { Switch, DirectPanel, useDirect } from "./Direct.jsx";
import { VoiceTrack, revealFilm } from "./production.js";
import {
  saveTake,
  cameraTarget,
  api,
  record,
  release,
  download,
  wait,
  message,
} from "./client.js";
import { modes, roles } from "./game.mjs";
import { Monitor } from "./Monitor.jsx";
import { HistoryPanel, Modal, Settings, Result } from "./Panels.jsx";
import { Wave } from "./Wave.jsx";

const stopTracks = (s) =>
  s?.getTracks().forEach((track) => {
    track.onended = null;
    track.stop();
  });
const langAtStart =
  (new URLSearchParams(location.search).get("lang") === "fr" ? "fr" : null) ||
  localStorage.getItem("language") ||
  (/^(fr|en)/.test(navigator.language) ? navigator.language.slice(0, 2) : "en");
function Studio() {
  const [lang, setLang] = useState(langAtStart);
  const t = (fr, en) => (lang === "fr" ? fr : en);
  const [mode, setMode] = useState("voice"),
    [phase, setPhase] = useState("idle"),
    [rows, setRows] = useState([]),
    [selected, select] = useState(null);
  const [modal, setModal] = useState(null),
    [focus, setFocus] = useState(false),
    [flip, setFlip] = useState(true),
    [stream, setStream] = useState(null);
  const [withSound, setSound] = useState(false),
    [count, setCount] = useState(0),
    [elapsed, setElapsed] = useState(0);
  const [notice, setNotice] = useState(""),
    [authError, setAuthError] = useState(false),
    [speaking, setSpeaking] = useState(false);
  const [mixChoice, setMixChoice] = useState(null);
  const [config, setConfig] = useState({ enabled: ["manual"], models: [] });
  const [prefs, setPrefs] = useState({
    tracking: true,
    mic: false,
    save: null,
    automatic: true,
    liveCaptions: false,
    delay: 3,
    voice: "manual",
    bluff: "manual",
    speaker: "",
    camera: "",
    model: "",
  });
  const [voices, setVoices] = useState([]),
    [devices, setDevices] = useState([]);
  const file = useRef(null),
    rec = useRef(null),
    lock = useRef(false),
    seq = useRef(0),
    waitId = useRef(0),
    request = useRef(null),
    showVideo = useRef(null),
    autoSensor = useRef(null),
    autoGate = useRef(null),
    revealScreen = useRef(null),
    replay = useRef(null),
    revealSeq = useRef(0),
    interrupt = useRef(null),
    archives = useRef(new Map());
  const [saved, markSaved] = useState("");
  const save = prefs.save ?? config.saveDefault ?? false;
  const busy = phase !== "idle",
    recording = phase === "record",
    isCounting = phase === "count";
  const take = rows.find((row) => row.number === selected);
  const set = (patch) => setPrefs((prev) => ({ ...prev, ...patch }));
  const titles = {
    voice: t("Lecture labiale", "Lip reading"),
    bluff: t("Détecteur de bluff", "Bluff detector"),
    duel: t("Double jeu", "Double play"),
  };
  const desc = {
    voice: t(
      "Cadre ton visage de près. Articule une phrase courte puis marque une pause.",
      "Frame your face closely. Mouth a short sentence and pause.",
    ),
    bluff: t(
      "Raconte une vérité ou invente un mensonge. L’IA parie sur ton bluff.",
      "Tell the truth or make something up. AI bets on your bluff.",
    ),
    duel: t(
      "Cache une carte. Dis « ma carte est rouge » ou « ma carte est noire ». Tu peux bluffer.",
      "Hide a card. Say “my card is red” or “my card is black”. You can bluff.",
    ),
  };
  const freeMix =
    mode === "duel" &&
    (take?.freeMix ?? mixChoice ?? config.enabled.includes("gemini"));
  const graded = rows.filter((r) => r.mode === mode && r.truth && !r.freeMix);
  const round =
    mode === "duel"
      ? graded.length + 1
      : rows.filter((r) => r.mode === mode).length + 1;
  const end = mode === "duel" && !freeMix && graded.length >= 10;

  const videoNumber = take?.number ?? seq.current + 1;
  const labels = {
    history: t("Prises", "Takes"),
    settings: t("Réglages", "Settings"),
    help: t("Guide du jeu", "How to play"),
    welcome: "ChatGPT",
    reset: t("Nouvelle partie", "New game"),
  };
  const clock =
    new Date(elapsed).toISOString().slice(14, 19) +
    "." +
    String(Math.floor((elapsed % 1000) / 10)).padStart(2, "0");
  const error = (reason) => setNotice(message(reason, t));
  const firstConfig = useRef(true),
    hasAccount = useRef(false);
  function configure(c) {
    const initial = firstConfig.current;
    firstConfig.current = false;
    const newLogin = c.enabled.includes("chatgpt") && !hasAccount.current;
    hasAccount.current = c.enabled.includes("chatgpt");
    setConfig(c);
    setPrefs((prev) => {
      const preferred =
        c.models.find((m) => m.id === prev.model) ||
        c.models.find((m) => m.id === "gpt-6.3-astra");
      return {
        ...prev,
        model: preferred?.id || c.models[0]?.id || "",
        voice:
          newLogin && prev.voice === "manual"
            ? "chatgpt"
            : c.enabled.includes(prev.voice)
              ? prev.voice
              : "manual",
        bluff:
          initial && c.enabled.includes("gemini")
            ? "gemini"
            : c.enabled.includes(prev.bluff)
              ? prev.bluff
              : "manual",
      };
    });
  }
  const refresh = () =>
    api("status")
      .then((c) => {
        configure(c);
        return c;
      })
      .catch(() => {
        error("service");
      });
  useEffect(() => {
    document.documentElement.lang = lang;
    localStorage.setItem("language", lang);
  }, [lang]);
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 45000);
    const load = () =>
      setVoices(
        window.speechSynthesis?.getVoices().filter((v) => v.localService) || [],
      );
    load();
    window.speechSynthesis?.addEventListener("voiceschanged", load);
    return () => {
      clearInterval(timer);
      window.speechSynthesis?.removeEventListener("voiceschanged", load);
    };
  }, []);
  useEffect(() => {
    const prevent = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    if (rows.length || busy) window.addEventListener("beforeunload", prevent);
    return () => window.removeEventListener("beforeunload", prevent);
  }, [busy, rows.length]);
  const stopVoice = () => {
    window.speechSynthesis?.cancel();
    setSpeaking(false);
  };
  function speak(text, onstart) {
    stopVoice();
    if (!window.speechSynthesis) return error("voice");
    const voice =
      voices.find((v) => v.voiceURI === prefs.speaker) ||
      voices.find((v) => v.lang.startsWith(lang)) ||
      voices[0];
    if (!voice) return error("voice");
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === "fr" ? "fr-FR" : "en-US";
    u.voice = voice;
    if (onstart) u.onstart = () => onstart(performance.now(), 0);
    u.onend = () => setSpeaking(false);
    u.onerror = (e) => {
      setSpeaking(false);
      if (!["interrupted", "canceled"].includes(e.error)) error("voice");
    };
    showVideo.current?.pause();
    setSpeaking(true);
    speechSynthesis.speak(u);
  }
  const d = useDirect({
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
  });
  const direct = d.direct && !take;
  const free = !busy && !take && (!end || direct);
  const isDirectPhase = ["arming", "live", "saving"].includes(phase);
  const native = config.nativeAudio;
  const auto =
    native &&
    prefs.automatic &&
    mode !== "bluff" &&
    roles(mode).every((role) => prefs[role] !== "manual");
  autoSensor.current = (video, overlay, points, now) => {
    if (!autoGate.current || !recording || !video) return;
    const b = mouth(points, video.videoWidth, video.videoHeight);
    if (autoGate.current.feed(now, b?.features, null)) stop();
  };
  useEffect(() => {
    if (withSound !== "final" || !take?.final || !showVideo.current) return;
    const el = showVideo.current;
    el.play().catch((e) => {
      if (el === showVideo.current && e.name === "NotAllowedError")
        error("autoplay");
    });
  }, [take?.final, withSound]);

  function warm() {
    if (native)
      api(
        "speech",
        JSON.stringify({ text: lang === "fr" ? "Prêt" : "Ready", lang }),
      ).catch(() => {});
  }
  function closeCamera() {
    stopTracks(stream);
    setStream(null);
  }
  function reset() {
    stopVoice();
    setSound(false);
    select(null);
    setFocus(false);
    setElapsed(0);
    setNotice("");
  }
  function choose(m) {
    if (busy || m === mode) return;
    reset();
    closeCamera();
    setMode(m);
    const pending = [...rows]
      .reverse()
      .find((r) => r.mode === m && !r.truth && (!r.reveal || m !== "voice"));
    if (
      !(m === "bluff" && prefs.bluff === "gemini") &&
      pending &&
      !(
        m === "duel" &&
        rows.filter((r) => r.mode === "duel" && !r.freeMix && r.truth).length >=
          10
      )
    ) {
      closeCamera();
      select(pending.number);
    }
  }
  async function openCamera() {
    if (lock.current) return;
    setNotice("");
    setPhase("opening");
    warm();
    lock.current = true;
    const id = ++waitId.current;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw Error("camera");
      const video = {
        ...cameraTarget(
          direct,
          save,
          navigator.userAgentData?.platform || navigator.platform,
        ),
        ...(prefs.camera
          ? { deviceId: { exact: prefs.camera } }
          : { facingMode: "user" }),
      };
      let media;
      try {
        media = await navigator.mediaDevices.getUserMedia({
          video,
          audio: direct ? false : prefs.mic,
        });
      } catch (e) {
        if (id !== waitId.current) return;
        if (
          direct ||
          !prefs.mic ||
          (prefs.camera && e.name === "OverconstrainedError")
        )
          throw e;
        media = await navigator.mediaDevices.getUserMedia({
          video,
          audio: false,
        });
        setNotice(
          t(
            "Micro indisponible. La prise sera muette.",
            "Microphone unavailable. The recording will be silent.",
          ),
        );
      }
      if (id !== waitId.current) {
        stopTracks(media);
        return;
      }
      media.getVideoTracks()[0].onended = () => {
        interrupt.current?.();
        stopTracks(media);
        setStream(null);
        error("recording");
      };
      setStream(media);
      navigator.mediaDevices
        .enumerateDevices()
        .then(setDevices)
        .catch(() => {});
      return media;
    } catch (e) {
      if (id === waitId.current) {
        error(
          e.name === "OverconstrainedError"
            ? "NotFoundError"
            : e.name === "Error"
              ? "camera"
              : e.name,
        );
        set({ camera: "" });
      }
    } finally {
      if (id === waitId.current) unlock();
    }
  }
  function unlock() {
    lock.current = false;
    setPhase("idle");
  }
  interrupt.current = cancel;
  function cancel() {
    if (isDirectPhase) {
      if (phase !== "saving") void d.end();
      return;
    }
    if (phase === "reveal") {
      replay.current?.abort();
      stopVoice();
      return;
    }
    autoGate.current = null;
    waitId.current++;
    request.current?.abort();
    const r = rec.current;
    if (r) {
      r.onstop = null;
      if (r.state === "recording") r.stop();
      rec.current = null;
    }
    setElapsed(0);
    unlock();
  }
  async function prepare(blob, oneClick = false) {
    const id = ++waitId.current;
    lock.current = true;
    setPhase("prepare");
    setNotice("");
    setFocus(false);
    rec.current = null;
    closeCamera();
    if (blob.size > 80 * 1024 * 1024) {
      error("length");
      unlock();
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    try {
      const muted = await api("mute", blob, controller.signal);
      if (id !== waitId.current) return;
      const row = {
        number: ++seq.current,
        mode,
        freeMix,
        url: URL.createObjectURL(muted),
        original: URL.createObjectURL(blob),
        ext: blob.type.includes("webm")
          ? "webm"
          : blob.type.includes("quicktime")
            ? "mov"
            : "mp4",
        reveal: 0,
      };
      if (save) {
        try {
          const a = await saveTake(row, blob, muted);
          if (id !== waitId.current) {
            release(row);
            return;
          }
          archives.current.set(row.number, a);
          markSaved(a.name);
        } catch (e) {
          error(e.message === "space" ? "space" : "archive");
        }
      }
      if (id !== waitId.current) {
        release(row);
        return;
      }
      if (oneClick) {
        try {
          setPhase("framing");
          const result = await finishTake(
            row,
            muted,
            prefs,
            lang,
            controller.signal,
            archives.current.get(row.number),
            (p) => {
              if (waitId.current === id) setPhase(p);
            },
          );
          Object.assign(row, result);
          if (result.warning) error(result.warning);
        } catch (e) {
          if (id === waitId.current) error(e.message);
        }
      }
      if (id !== waitId.current) {
        release(row);
        return;
      }
      setRows((prev) => [...prev, row]);
      select(row.number);
      setSound(row.final ? "final" : false);
    } catch (e) {
      if (id === waitId.current) error(e.message);
    } finally {
      if (id === waitId.current) unlock();
    }
  }
  function stop() {
    autoGate.current = null;
    if (rec.current?.state === "recording") {
      rec.current.stop();
      setPhase("prepare");
    }
  }
  async function start() {
    if (!free || lock.current) return;
    if (direct && !d.ready) return setModal("settings");
    if (!stream && !auto) return openCamera();
    if (direct) return d.start();
    const source = stream || (await openCamera());
    if (!source || !source.active) return;
    const id = ++waitId.current;
    lock.current = true;
    stopVoice();
    setNotice("");
    setElapsed(0);
    for (let n = prefs.delay; n > 0; n--) {
      setPhase("count");
      setCount(n);
      await wait(1000);
      if (id !== waitId.current) return;
    }
    try {
      autoGate.current = auto ? new Gate(14400, 820) : null;
      rec.current = record(
        source,
        (blob) => {
          if (id === waitId.current) {
            stopTracks(source);
            setStream(null);
            prepare(blob, auto);
          }
        },
        () => {
          if (id === waitId.current) {
            stopTracks(source);
            setStream(null);
            unlock();
            error("recording");
          }
        },
      );
      setPhase("record");
    } catch {
      unlock();
      error("recording");
    }
  }
  useEffect(() => {
    if (!recording) return;
    const origin = performance.now();
    const interval = setInterval(() => {
      const dt = performance.now() - origin;
      setElapsed(dt);
      if (dt >= 14500) stop();
    }, 40);
    return () => clearInterval(interval);
  }, [recording]);
  async function reveal(index, spoken, text, bluff) {
    if (lock.current) return;
    stopVoice();
    const a = archives.current.get(take.number);
    if (
      !a &&
      !native &&
      matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      update({ reveal: index });
      if (spoken) speak(spoken);
      return;
    }
    lock.current = true;
    setPhase("reveal");
    setNotice("");
    const control = (replay.current = new AbortController());
    showVideo.current?.pause();
    setSound(false);
    let track;
    const onFail = (e) => error(e.message);
    try {
      track = new VoiceTrack(native, lang, speak);
      await revealFilm({
        screen: revealScreen.current,
        row: take,
        text,
        spoken,
        bluff,
        lang,
        track,
        archive: a,
        file: "reveal-" + ++revealSeq.current,
        signal: control.signal,
        onFail,
      });
      if (a) markSaved(a.name);
    } catch (e) {
      if (!control.signal.aborted) error(e.message);
    } finally {
      track?.close();
      if (!control.signal.aborted) update({ reveal: index });
      unlock();
    }
  }
  const update = (patch) => {
    const a = archives.current.get(selected);
    if (a) {
      const { url, original, final, ...attrs } = patch;
      void a.event({ type: "update", ...attrs }).catch(() => error("archive"));
    }
    if (patch.reveal > 0) setSound(false);
    setRows((prev) =>
      prev.map((r) => (r.number === selected ? { ...r, ...patch } : r)),
    );
  };
  async function analyze(role) {
    if (lock.current) return;
    stopVoice();
    showVideo.current?.pause();
    const id = ++waitId.current;
    lock.current = true;
    setPhase("analysis");
    setNotice("");
    const controller = new AbortController();
    request.current = controller;
    try {
      const data = await (await fetch(take.url)).blob();
      if (take.final && role === "voice") {
        setPhase("framing");
        const result = await finishTake(
          take,
          data,
          prefs,
          lang,
          controller.signal,
          archives.current.get(selected),
          (p) => {
            if (id === waitId.current) setPhase(p);
          },
          ++revealSeq.current,
        );
        if (waitId.current !== id) {
          URL.revokeObjectURL(result.final);
          return;
        }
        URL.revokeObjectURL(take.final);
        update(result);
        setSound("final");
        if (result.warning) error(result.warning);
        return;
      }
      const roles = role === "both" ? ["voice", "bluff"] : [role];
      const responses = await Promise.allSettled(
        roles.map(async (r) => {
          const query = new URLSearchParams({
            mode: take.freeMix && r === "voice" ? "voice" : mode,
            lang,
            role: r,
            provider: prefs[r],
            model: prefs.model,
          });
          if (r === "voice" && prefs[r] === "chatgpt") {
            const framing = await inspect(take.url, controller.signal);
            if (!framing) throw Error("framing");
            query.set("framing", framing.join(","));
          }
          const answer = await api("predict?" + query, data, controller.signal);
          if (id === waitId.current)
            update({
              [r]: answer.result,
              [r + "Source"]: answer.source,
              ...(take.reveal ? { reveal: 0 } : {}),
            });
        }),
      );
      const failure = responses.find((r) => r.status === "rejected");
      if (failure) throw failure.reason;
    } catch (e) {
      if (id === waitId.current) error(e.message);
    } finally {
      if (id === waitId.current) unlock();
    }
  }
  useEffect(() => {
    const hidden = () => {
      if (document.hidden && d.running) void d.end();
    };
    document.addEventListener("visibilitychange", hidden);
    return () => document.removeEventListener("visibilitychange", hidden);
  });
  useEffect(() => {
    const key = (e) => {
      if (
        modal ||
        e.repeat ||
        e.altKey ||
        e.metaKey ||
        e.ctrlKey ||
        e.target.matches("input,select,textarea,[contenteditable]")
      )
        return;
      if (e.key === "Escape") {
        if (busy) cancel();
        else setFocus(false);
        return;
      }
      if (e.code === "Space" && !e.target.closest("button,a,video")) {
        e.preventDefault();
        if (d.running) void d.end();
        else if (recording) stop();
        else if (free) start();
      }
      if (["1", "2", "3"].includes(e.key)) choose(modes[+e.key - 1]);
      if (e.key === "f" && !take) setFocus((s) => !s);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const authPoll = useRef(0);
  async function login(newAccount) {
    const tab = window.open("about:blank", "_blank");
    if (!tab) {
      setAuthError(true);
      return;
    }
    setAuthError(false);
    try {
      const { url } = await api("login?new=" + (newAccount ? "1" : "0"));
      tab.opener = null;
      tab.location.replace(url);
      const n = ++authPoll.current;
      for (let i = 0; i < 150 && authPoll.current === n; i++) {
        await wait(2000);
        const c = await refresh();
        if (!c || authPoll.current !== n || c.failure) break;
        if (c.models.length) {
          set({ voice: "chatgpt" });
          setModal("welcome");
          return;
        }
        if (tab.closed) break;
      }
    } catch {
      tab.close();
      setAuthError(true);
    }
  }
  function cleanup(duelOnly = false) {
    for (const row of rows)
      if (!duelOnly || (row.mode === "duel" && !row.freeMix)) {
        release(row);
        archives.current.delete(row.number);
      }
    setRows(duelOnly ? rows.filter((r) => r.mode !== "duel" || r.freeMix) : []);
    reset();
    setModal(null);
  }
  const currentSource = (role) =>
    prefs[role] === "chatgpt"
      ? prefs.model
      : prefs[role] === "custom"
        ? "HTTP"
        : prefs[role] === "compatible"
          ? config.custom
          : role === "voice"
            ? "GPT-6.3 Astra"
            : "Gemini Decision 2";
  const modeProviders =
    direct && mode === "bluff" && d.captions ? ["voice", "bluff"] : roles(mode);
  const isManual = modeProviders.some((role) => prefs[role] === "manual");
  const total = (key) => graded.reduce((a, r) => a + r[key], 0);
  const hideCapture = end && !take && !direct;
  const nextLabel =
    auto && !busy
      ? t("Enregistrer et doubler", "Record and dub")
      : d.running
        ? t("Arrêter", "Stop")
        : phase === "saving"
          ? t("Export…", "Export…")
          : direct && !busy && !d.ready
            ? t("Connecter une IA", "Connect AI")
            : direct && stream && !busy
              ? t("Lancer le direct", "Start live")
              : recording
                ? t("Arrêter", "Stop")
                : busy
                  ? t("Annuler", "Cancel")
                  : stream
                    ? t("Enregistrer", "Record")
                    : t("Activer la caméra", "Enable camera");
  return (
    <div className={"studio " + (focus ? "focus" : "")}>
      <header>
        <div className="brand">
          <img src="/logo.svg" alt="" />
          Blufflens
        </div>
        <nav
          aria-label={t("Mode de jeu", "Mode")}
          style={{ "--tab": modes.indexOf(mode) }}
        >
          {modes.map((m, i) => (
            <button
              key={m}
              aria-pressed={mode === m}
              disabled={busy}
              onClick={() => choose(m)}
            >
              <span>0{i + 1}</span>
              {
                [
                  t("Lecture labiale", "Lip reading"),
                  t("Bluff", "Bluff"),
                  t("Double jeu", "Double play"),
                ][i]
              }
            </button>
          ))}
        </nav>
        <div className="actions">
          <button
            className="textbtn locale"
            disabled={busy}
            onClick={() => {
              stopVoice();
              setLang(lang === "fr" ? "en" : "fr");
              set({ speaker: "" });
            }}
          >
            {lang.toUpperCase()}
          </button>
          <button
            className="icon historyButton"
            disabled={busy}
            title={labels.history}
            onClick={() => setModal("history")}
          >
            <History />
            {rows.length > 0 && <i />}
          </button>
          <button
            className="icon"
            title={labels.settings}
            disabled={busy}
            onClick={() => setModal("settings")}
          >
            <Settings2 />
          </button>
        </div>
      </header>
      <main className="console">
        <section className="stage">
          <Monitor
            {...{
              stream,
              take,
              phase,
              t,
              mode,
              time: clock,
              trackingOn: direct || auto || prefs.tracking,
              sensor: direct ? d.sensor : auto ? autoSensor : null,
              direct,
              feed: d.status,
              revealScreen,
              flip,
              setFlip,
              focus,
              setFocus,
              withSound,
              setSound,
              showVideo,
              count,
            }}
          />
          <div className={"controls " + (take ? "reviewControls" : "")}>
            {hideCapture ? (
              <button className="btn primary" onClick={() => setModal("reset")}>
                <RotateCcw />
                {t("Nouvelle partie", "New game")}
              </button>
            ) : take ? (
              <>
                <button
                  className="btn secondary"
                  disabled={busy}
                  onClick={() => {
                    stopVoice();
                    setSound(
                      withSound === true
                        ? take.final
                          ? "final"
                          : false
                        : true,
                    );
                  }}
                >
                  {withSound === true ? <MicOff /> : <Volume2 />}
                  {withSound === true
                    ? take.final
                      ? t("Montage", "Final edit")
                      : t("Copie muette", "Silent copy")
                    : t("Original", "Original")}
                </button>
                <button className="btn primary" onClick={busy ? cancel : reset}>
                  {busy
                    ? t("Annuler", "Cancel")
                    : end
                      ? t("Bilan", "Summary")
                      : t("Nouvelle prise", "New take")}
                  <ArrowRight />
                </button>
                {take.final && (
                  <button
                    className="btn secondary"
                    onClick={() =>
                      download(take.final, "blufflens-" + take.number + ".mp4")
                    }
                  >
                    <Download />
                    MP4
                  </button>
                )}
                <button
                  className="icon"
                  title={t("Télécharger l’original", "Save original")}
                  onClick={() =>
                    download(
                      take.original,
                      "take-" + take.number + "." + take.ext,
                    )
                  }
                >
                  <Download />
                </button>
                <button
                  className="icon"
                  title={t("Télécharger sans son", "Save muted clip")}
                  onClick={() =>
                    download(take.url, "silent-" + take.number + ".mp4")
                  }
                >
                  <MicOff />
                </button>
              </>
            ) : (
              <>
                <button
                  className={
                    "btn " + (recording || d.running ? "danger" : "primary")
                  }
                  disabled={phase === "saving"}
                  onClick={
                    recording
                      ? stop
                      : d.running
                        ? () => d.end()
                        : busy
                          ? cancel
                          : start
                  }
                >
                  {recording || d.running ? (
                    <Square fill="currentColor" />
                  ) : busy ? (
                    <X />
                  ) : stream ? (
                    <i className="recordicon" />
                  ) : (
                    <Video />
                  )}
                  {nextLabel}
                  <kbd>
                    {busy && !recording && !d.running
                      ? "esc"
                      : t("espace", "space")}
                  </kbd>
                </button>
                {!busy && (
                  <>
                    {!direct && (
                      <button
                        className="btn secondary"
                        onClick={() => file.current.click()}
                      >
                        <Upload />
                        {auto
                          ? t("Importer et doubler", "Import and dub")
                          : t("Importer", "Import")}
                      </button>
                    )}
                    {stream && (
                      <button
                        className="icon"
                        title={t("Couper la caméra", "Close camera")}
                        onClick={closeCamera}
                      >
                        <VideoOff />
                      </button>
                    )}
                  </>
                )}
              </>
            )}
            <input
              type="file"
              ref={file}
              hidden
              accept="video/mp4,video/webm,video/quicktime,.mov,.webm,.mp4"
              onChange={(e) => {
                const blob = e.target.files[0];
                e.target.value = "";
                if (blob && free && !lock.current) prepare(blob, auto);
              }}
            />
          </div>
          {notice && (
            <div className="notification" role="alert">
              {notice}
              <button className="icon" onClick={() => setNotice("")} title="OK">
                <X />
              </button>
            </div>
          )}
        </section>
        <aside className={take ? "activeTake" : ""} key={mode}>
          <div className="caprow">
            <span className="caps accent">
              <i /> {t("Épreuve", "Challenge")} 0{modes.indexOf(mode) + 1}
            </span>
            <button
              className="icon"
              title={labels.help}
              onClick={() => setModal("help")}
              disabled={busy}
            >
              <CircleHelp />
            </button>
          </div>
          <h1>{titles[mode]}</h1>
          {mode === "bluff" && !take && <Switch {...{ d, busy, t }} />}
          {mode === "duel" && !direct && !take && (
            <div className="engine mixType">
              <button
                disabled={busy}
                aria-pressed={freeMix}
                onClick={() => setMixChoice(true)}
              >
                {t("Phrase libre", "Free speech")}
              </button>
              <button
                disabled={busy}
                aria-pressed={!freeMix}
                onClick={() => setMixChoice(false)}
              >
                {t("Jeu de cartes", "Card game")}
              </button>
            </div>
          )}
          <p className="subtitle">
            {direct
              ? mode === "bluff"
                ? t(
                    "Un pari par réponse. Un jeu, pas une preuve de mensonge.",
                    "A bet per answer. Just a game, never proof of lying.",
                  )
                : mode === "duel"
                  ? t(
                      "Articule librement. L’IA parle et parie sur ton bluff. C’est un jeu.",
                      "Speak freely. AI reads your lips and bets on your bluff for fun.",
                    )
                  : t(
                      "Articule face caméra. La voix et les sous-titres suivent tes lèvres.",
                      "Mouth a phrase. The voice and captions follow your lips.",
                    )
              : freeMix
                ? t(
                    "Dis une phrase et essaie de bluffer. Les deux modèles voient uniquement la prise muette.",
                    "Say a phrase and try to bluff. Both models see only the silent take.",
                  )
                : desc[mode]}
          </p>
          <button
            className="source"
            onClick={() => setModal("settings")}
            disabled={busy}
          >
            <span className="dot" />{" "}
            <span>
              {[...new Set(modeProviders.map(currentSource))].join(" + ")}
            </span>
            <ChevronRight />
          </button>
          {auto && !take && (
            <div className="autoLine">
              <span className="caps">{t("Doublage auto", "Auto dubbing")}</span>
              <p>
                {t(
                  "Après ta pause, la prise muette part aux modèles indiqués. La vidéo doublée démarre ici.",
                  "Pause to send the silent take to the listed models. Your dubbed video plays here.",
                )}
              </p>
            </div>
          )}
          {direct ? (
            <DirectPanel {...{ d, t, busy, phase, set }} />
          ) : take ? (
            <Result
              key={selected}
              {...{
                take,
                mode,
                t,
                lang,
                prefs,
                update,
                analyze,
                animate: reveal,
                full: end && !take.truth,
                phase,
                speak,
                speaking,
                stopVoice,
                settings: () => setModal("settings"),
                config,
              }}
            />
          ) : (
            <div className="blank">
              {mode === "voice" || freeMix ? (
                <Wave active={recording} />
              ) : mode === "bluff" ? (
                <div className="gauge">
                  <span />
                  {Array.from({ length: 33 }, (_, i) => (
                    <i key={i} />
                  ))}
                </div>
              ) : (
                <div className="duelScore">
                  <div>
                    {t("Lèvres", "Lips")}
                    <b>
                      {total("voicePoint")}
                      <small>/10</small>
                    </b>
                  </div>
                  <div>
                    Bluff
                    <b>
                      {total("bluffPoint")}
                      <small>/10</small>
                    </b>
                  </div>
                </div>
              )}
              <b>
                {end
                  ? t("Partie terminée", "Game complete")
                  : recording
                    ? t("Prise en cours", "Recording")
                    : isCounting
                      ? t("Prépare-toi", "Get ready")
                      : mode === "duel" && !freeMix
                        ? t("Manche ", "Round ") + round + " / 10"
                        : t("En attente d’une prise", "Waiting for a take")}
              </b>
              <p>
                {mode === "voice"
                  ? t(
                      "La phrase apparaîtra ici.",
                      "The sentence will appear here.",
                    )
                  : t(
                      "Un pari pour le jeu, pas une preuve.",
                      "A guess for fun, never proof.",
                    )}
              </p>
            </div>
          )}
          <div className="panelFoot">
            <div>
              <span className="caps">
                {take
                  ? t("Prise", "Take")
                  : isManual
                    ? t("Transfert", "Transfer")
                    : t("Connexion", "Connection")}
              </span>
              {take
                ? "#" + String(take.number).padStart(2, "0")
                : isManual
                  ? t("Manuel", "Manual")
                  : t("Directe", "Direct")}
            </div>
            <button
              className="icon"
              title={labels.settings}
              disabled={busy}
              onClick={() => setModal("settings")}
            >
              <SlidersHorizontal />
            </button>
          </div>
        </aside>
      </main>
      <footer>
        <div>
          <ShieldCheck />
          {save ? (
            <span title={saved}>
              {saved
                ? t("Sauvegardé", "Saved") + " · "
                : t("Sauvegarde auto", "Auto-save") + " · "}
              ~/{config.movieDir}/Blufflens
            </span>
          ) : (
            t("En mémoire", "In memory")
          )}
        </div>
        <span className="caps">
          {direct ? (
            t("Direct · micro coupé", "Live · mic off")
          ) : (
            <>
              {t("prise", "take")} {String(videoNumber).padStart(2, "0")} <i />{" "}
              15 s max
            </>
          )}
        </span>
        <button
          className="textbtn"
          onClick={() => setModal("help")}
          disabled={busy}
        >
          <Keyboard />
          {t("Raccourcis", "Shortcuts")}
        </button>
      </footer>
      {modal && (
        <Modal title={labels[modal]} close={() => setModal(null)}>
          {modal === "settings" && (
            <Settings
              {...{
                prefs,
                set,
                config,
                t,
                login,
                configure,
                logout: async () => {
                  authPoll.current++;
                  await api("logout");
                  await refresh();
                },
                devices,
                voices,
                error: authError,
                locked: !!stream,
              }}
            />
          )}
          {modal === "history" && (
            <HistoryPanel
              {...{
                rows,
                t,
                titles,
                restore: (row) => {
                  reset();
                  closeCamera();
                  setMode(row.mode);
                  select(row.number);
                  if (row.final) setSound("final");
                  setModal(null);
                },
                clear: () => cleanup(),
              }}
            />
          )}
          {modal === "welcome" && (
            <>
              <p>
                {t(
                  "Les analyses éligibles utilisent ton forfait ChatGPT ou tes crédits. Gère cet accès dans les paramètres ChatGPT.",
                  "Eligible analyses use your ChatGPT plan or credits. Manage access in ChatGPT settings.",
                )}
              </p>
              <button
                className="btn primary"
                onClick={() => setModal("settings")}
              >
                OK
              </button>
            </>
          )}
          {modal === "reset" && (
            <>
              <p>
                {t(
                  "Les dix manches et leurs clips seront retirés de la session. Sauvegarde tes prises avant de continuer.",
                  "This clears the ten rounds and their clips. Save your takes first.",
                )}
              </p>
              <button className="btn primary" onClick={() => cleanup(true)}>
                {labels.reset}
              </button>
            </>
          )}
          {modal === "help" && (
            <div className="guide">
              <p>
                {t(
                  "Filme une prise de 1 à 15 secondes ou importe un MP4, MOV ou WebM. Le son original reste sur ton appareil. La copie sans son part vers le modèle uniquement quand tu le demandes.",
                  "Record 1–15 seconds or import an MP4, MOV or WebM. Original audio stays on this device. Only the silent copy is shared when you request it.",
                )}
              </p>
              <h3>{t("Doublage et bluff", "Dubbing and bluff")}</h3>
              <p>
                {t(
                  "En lecture et en double jeu, clique sur Enregistrer et doubler. Articule après le compte à rebours et marque une pause. Le direct est réservé au bluff, sans micro.",
                  "For lip reading and double play, click Record and dub. Mouth a line after the countdown, then pause. Live is available only in Bluff, with the mic off.",
                )}
              </p>
              <p>
                {t(
                  "Garde l’onglet visible. Attends la fin de la voix avant d’arrêter. Le délai affiché estime le temps entre le dernier mouvement détecté et la lecture du son.",
                  "Keep this tab visible. Wait for the voice before stopping. Latency estimates time from the last detected movement to audio playback.",
                )}
              </p>
              <h3>{t("Double jeu", "Double play")}</h3>
              <p>
                {t(
                  "Mélange cinq papiers « vérité » et cinq « bluff ». Tire un papier et une carte avant chaque prise. Remets la carte dans le jeu. Prononce la couleur selon ta consigne. Une fois les paris révélés, indique la couleur annoncée puis la vraie. Chaque modèle marque un point par bonne réponse.",
                  "Shuffle five truth and five bluff slips. Draw a slip and a card before each take. Return the card to the deck. State a color according to the slip. After the reveal, enter the spoken color and the actual one. Each correct guess earns one point.",
                )}
              </p>
              <p>
                {t(
                  "Les repères de visage ne sont pas une mesure de sincérité. Si la sauvegarde est activée, les fichiers restent sur disque après fermeture.",
                  "The face overlay does not measure honesty. With auto-save enabled, files remain on disk when you close this tab.",
                )}
              </p>
              {["1 2 3", t("espace", "space"), "F", "Esc"].map((k, i) => (
                <div key={i}>
                  <kbd>{k}</kbd>
                  {
                    [
                      t("Choisir une épreuve", "Choose challenge"),
                      t("Caméra · démarrer · arrêter", "Camera · start · stop"),
                      t("Mode plateau", "Focus view"),
                      t(
                        "Annuler · quitter le mode plateau",
                        "Cancel · exit focus",
                      ),
                    ][i]
                  }
                </div>
              ))}
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
createRoot(document.querySelector("#root")).render(<Studio />);
