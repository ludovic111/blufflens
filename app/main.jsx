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
import { api, record, release, download, wait, message } from "./client.js";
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
  const [config, setConfig] = useState({ enabled: ["manual"], models: [] });
  const [prefs, setPrefs] = useState({
    tracking: true,
    mic: true,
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
    showVideo = useRef(null);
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
      "Articule une phrase face caméra. L’IA essaie de la prononcer à ta place.",
      "Say a sentence to the camera. AI tries to speak it back from your lips.",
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
  const graded = rows.filter((r) => r.mode === mode && r.truth);
  const round =
    mode === "duel"
      ? graded.length + 1
      : rows.filter((r) => r.mode === mode).length + 1;
  const end = mode === "duel" && graded.length >= 10;
  const free = !busy && !take && !end;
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
  function configure(c) {
    setConfig(c);
    setPrefs((prev) => {
      const preferred =
        c.models.find((m) => m.id === prev.model) ||
        c.models.find((m) => m.id === "gpt-6.3-astra");
      return {
        ...prev,
        model: preferred?.id || c.models[0]?.id || "",
        voice: c.enabled.includes(prev.voice) ? prev.voice : "manual",
        bluff: c.enabled.includes(prev.bluff) ? prev.bluff : "manual",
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
  function speak(text) {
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
    u.onend = () => setSpeaking(false);
    u.onerror = (e) => {
      setSpeaking(false);
      if (!["interrupted", "canceled"].includes(e.error)) error("voice");
    };
    showVideo.current?.pause();
    setSpeaking(true);
    speechSynthesis.speak(u);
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
    setMode(m);
    const pending = [...rows]
      .reverse()
      .find((r) => r.mode === m && !r.truth && (!r.reveal || m !== "voice"));
    if (
      pending &&
      !(
        m === "duel" &&
        rows.filter((r) => r.mode === "duel" && r.truth).length >= 10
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
    lock.current = true;
    const id = ++waitId.current;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw Error("camera");
      const video = {
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30 },
        ...(prefs.camera
          ? { deviceId: { exact: prefs.camera } }
          : { facingMode: "user" }),
      };
      let media;
      try {
        media = await navigator.mediaDevices.getUserMedia({
          video,
          audio: prefs.mic,
        });
      } catch (e) {
        if (id !== waitId.current) return;
        if (!prefs.mic || (prefs.camera && e.name === "OverconstrainedError"))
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
        cancel();
        stopTracks(media);
        setStream(null);
        error("recording");
      };
      setStream(media);
      navigator.mediaDevices
        .enumerateDevices()
        .then(setDevices)
        .catch(() => {});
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
  function cancel() {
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
  async function prepare(blob) {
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
        url: URL.createObjectURL(muted),
        original: URL.createObjectURL(blob),
        ext: blob.type.includes("webm")
          ? "webm"
          : blob.type.includes("quicktime")
            ? "mov"
            : "mp4",
        reveal: 0,
      };
      setRows((prev) => [...prev, row]);
      select(row.number);
      setSound(false);
    } catch (e) {
      if (id === waitId.current) error(e.message);
    } finally {
      if (id === waitId.current) unlock();
    }
  }
  function stop() {
    if (rec.current?.state === "recording") {
      rec.current.stop();
      setPhase("prepare");
    }
  }
  async function start() {
    if (!free || lock.current) return;
    if (!stream) return openCamera();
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
      rec.current = record(
        stream,
        (blob) => {
          if (id === waitId.current) prepare(blob);
        },
        () => {
          if (id === waitId.current) {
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
  const update = (patch) => {
    if (patch.reveal > 0) setSound(false);
    setRows((prev) =>
      prev.map((r) => (r.number === selected ? { ...r, ...patch } : r)),
    );
  };
  async function analyze(role) {
    if (lock.current) return;
    const id = ++waitId.current;
    lock.current = true;
    setPhase("analysis");
    setNotice("");
    const controller = new AbortController();
    request.current = controller;
    try {
      const query = new URLSearchParams({
        mode,
        lang,
        role,
        provider: prefs[role],
        model: prefs.model,
      });
      const data = await (await fetch(take.url)).blob();
      const answer = await api("predict?" + query, data, controller.signal);
      if (id === waitId.current)
        update({ [role]: answer.result, [role + "Source"]: answer.source });
    } catch (e) {
      if (id === waitId.current) error(e.message);
    } finally {
      if (id === waitId.current) unlock();
    }
  }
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
        if (recording) stop();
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
    for (const row of rows) if (!duelOnly || row.mode === "duel") release(row);
    setRows(duelOnly ? rows.filter((r) => r.mode !== "duel") : []);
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
  const modeProviders = roles(mode);
  const isManual = modeProviders.some((role) => prefs[role] === "manual");
  const total = (key) => graded.reduce((a, r) => a + r[key], 0);
  const hideCapture = end && !take;
  const nextLabel = recording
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
              trackingOn: prefs.tracking,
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
                    setSound(!withSound);
                  }}
                >
                  {withSound ? <MicOff /> : <Volume2 />}
                  {withSound
                    ? t("Copie muette", "Silent copy")
                    : t("Original", "Original")}
                </button>
                <button
                  className="btn primary"
                  disabled={busy && phase !== "analysis"}
                  onClick={phase === "analysis" ? cancel : reset}
                >
                  {phase === "analysis"
                    ? t("Annuler", "Cancel")
                    : end
                      ? t("Bilan", "Summary")
                      : t("Nouvelle prise", "New take")}
                  <ArrowRight />
                </button>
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
                  className={"btn " + (recording ? "danger" : "primary")}
                  onClick={recording ? stop : busy ? cancel : start}
                >
                  {recording ? (
                    <Square fill="currentColor" />
                  ) : busy ? (
                    <X />
                  ) : stream ? (
                    <i className="recordicon" />
                  ) : (
                    <Video />
                  )}
                  {nextLabel}
                  <kbd>{busy && !recording ? "esc" : t("espace", "space")}</kbd>
                </button>
                {!busy && (
                  <>
                    <button
                      className="btn secondary"
                      onClick={() => file.current.click()}
                    >
                      <Upload />
                      {t("Importer", "Import")}
                    </button>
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
                if (blob && free && !lock.current) prepare(blob);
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
          <p className="subtitle">{desc[mode]}</p>
          <button
            className="source"
            onClick={() => setModal("settings")}
            disabled={busy}
          >
            <span className="dot" />{" "}
            <span>{modeProviders.map(currentSource).join(" + ")}</span>
            <ChevronRight />
          </button>
          {take ? (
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
              {mode === "voice" ? (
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
                      : mode === "duel"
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
          {t("Enregistrement local", "Local recording")}
        </div>
        <span className="caps">
          {t("prise", "take")} {String(videoNumber).padStart(2, "0")} <i /> 15 s
          max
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
              <h3>{t("Double jeu", "Double play")}</h3>
              <p>
                {t(
                  "Mélange cinq papiers « vérité » et cinq « bluff ». Tire un papier et une carte avant chaque prise. Remets la carte dans le jeu. Prononce la couleur selon ta consigne. Une fois les paris révélés, indique la couleur annoncée puis la vraie. Chaque modèle marque un point par bonne réponse.",
                  "Shuffle five truth and five bluff slips. Draw a slip and a card before each take. Return the card to the deck. State a color according to the slip. After the reveal, enter the spoken color and the actual one. Each correct guess earns one point.",
                )}
              </p>
              <p>
                {t(
                  "Les repères de visage ne sont pas une mesure de sincérité. Les vidéos restent en mémoire jusqu’à la fermeture de cet onglet.",
                  "The face overlay does not measure honesty. Takes stay in memory until this tab closes.",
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
