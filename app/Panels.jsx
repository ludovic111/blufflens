import React, { useState, useRef, useEffect } from "react";
import {
  ArrowUpRight,
  ArrowRight,
  AudioLines,
  Check,
  Copy,
  Download,
  Eye,
  LoaderCircle,
  MicOff,
  RotateCcw,
  ScanFace,
  Settings2,
  Square,
  Volume2,
  X,
  ChevronRight,
  EyeOff,
} from "lucide-react";
import { promptFor, score, roles } from "./game.mjs";
import { api, exportSession, playground, download } from "./client.js";

export function Modal({ title, close, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <section>
        <div className="modalhead">
          <h2>{title}</h2>
          <button className="icon" title="Fermer / Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </section>
    </dialog>
  );
}
function StudioProject({ t, configure, set, config }) {
  const [state, status] = useState("idle");
  const [projects, list] = useState([]);
  const [id, change] = useState("");
  async function find() {
    status("busy");
    try {
      const data = await api("google-projects");
      list(data.projects);
      change(data.projects[0] || "");
      status("ready");
    } catch {
      status("error");
    }
  }
  async function connect(id) {
    status("busy");
    try {
      configure(await api("google-project?id=" + encodeURIComponent(id)));
      set({ bluff: id ? "google" : "manual" });
      status("idle");
    } catch {
      status("error");
    }
  }
  return (
    <div className="connect google">
      <b>Gemini Decision 2</b>
      <p>
        {t(
          "Utilise ton compte gcloud actif. Les requêtes sont imputées au projet choisi. Vérifie les crédits avant tout envoi.",
          "Use your active gcloud account. Requests count against the selected project. Check your credits before sending.",
        )}
      </p>
      {config.project ? (
        <>
          <small>{config.project}</small>
          <button className="textbtn" onClick={() => connect("")}>
            {t("Délier le projet", "Unlink project")}
          </button>
        </>
      ) : state === "ready" ? (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              connect(id);
            }}
          >
            <input
              placeholder={t("Identifiant du projet", "Project ID")}
              aria-label={t("Identifiant du projet", "Project ID")}
              value={id}
              onChange={(e) => change(e.target.value)}
              list="projects"
            />
            <datalist id="projects">
              {projects.map((item) => (
                <option key={item} value={item} />
              ))}
            </datalist>
            <button
              className="icon"
              title={t("Lier le projet", "Link project")}
              disabled={!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(id)}
            >
              <Check />
            </button>
          </form>
        </>
      ) : (
        <button
          className="btn secondary"
          disabled={state === "busy"}
          onClick={find}
        >
          {state === "busy"
            ? t("Recherche…", "Searching…")
            : t("Choisir un projet AI Studio", "Choose AI Studio project")}
        </button>
      )}
      {state === "error" && (
        <p className="warn">
          {t(
            "Vérifie que Google Cloud CLI est installé et connecté. Tu peux aussi utiliser le transfert manuel.",
            "Check your Google Cloud CLI installation and sign-in. Manual transfer is also available.",
          )}
        </p>
      )}
    </div>
  );
}
export function Settings({
  configure,
  prefs,
  set,
  config,
  t,
  login,
  logout,
  devices,
  voices,
  error,
  locked,
}) {
  const providers = {
    manual: t("Transfert manuel", "Manual transfer"),
    google: "Gemini Decision 2 · Google Cloud",
    gemini: "Gemini Decision 2 · API",
    openai: "GPT-6.3 Astra · API",
    chatgpt: "ChatGPT · " + t("abonnement", "plan"),
    custom: "HTTP · " + t("personnalisé", "custom"),
    compatible: config.custom || "OpenAI-compatible",
  };
  const authed = config.enabled.includes("chatgpt");
  const options = (role) =>
    config.enabled
      .filter((id) => !(["google", "gemini"].includes(id) && role === "voice"))
      .map((id) => (
        <option key={id} value={id}>
          {providers[id]}
        </option>
      ));
  return (
    <div className="settings">
      <h3>{t("Modèles", "Models")}</h3>
      <div className="connect">
        <b>ChatGPT</b>
        <p>
          {t(
            "Les analyses lancées ici utilisent ton forfait ChatGPT ou tes crédits. Tu peux gérer cet accès dans ChatGPT. La connexion prend fin à la fermeture du serveur local.",
            "Analyses started here use your ChatGPT plan or credits. Manage access in ChatGPT. Sign-in lasts until the local server exits.",
          )}
        </p>
        {authed ? (
          <>
            <label>
              {t("Modèle", "Model")}
              <select
                value={prefs.model}
                onChange={(e) => set({ model: e.target.value })}
              >
                {config.models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <button className="textbtn" onClick={logout}>
              {t("Déconnecter ChatGPT", "Disconnect ChatGPT")}
            </button>
          </>
        ) : (
          <>
            <button className="btn white" onClick={() => login(false)}>
              {t("Continuer avec ChatGPT", "Continue with ChatGPT")}
              <ArrowUpRight />
            </button>
            <button className="textbtn" onClick={() => login(true)}>
              {t("Autre compte ou espace", "Different account or workspace")}
            </button>
          </>
        )}
        {(error || config.failure) && (
          <p className="warn">
            {t(
              "Connexion incomplète. Le transfert manuel reste disponible.",
              "Sign-in incomplete. Manual transfer is still available.",
            )}
          </p>
        )}
      </div>
      <StudioProject {...{ t, configure, set, config }} />
      {["voice", "bluff"].map((role) => (
        <label key={role}>
          {role === "voice"
            ? t("Lecture labiale", "Lip reading")
            : t("Bluff", "Bluff")}
          <select
            value={prefs[role]}
            onChange={(e) => set({ [role]: e.target.value })}
          >
            {options(role)}
          </select>
        </label>
      ))}
      <p>
        {t(
          "En manuel, utilise le MP4 muet dans ton assistant puis recopie sa réponse. Les autres connecteurs s’activent au lancement.",
          "In manual mode, share the muted MP4 with your assistant and enter its answer. Other connectors are configured at launch.",
        )}
      </p>
      <a className="textbtn" href={playground} target="_blank" rel="noreferrer">
        Decision 2 · AI Studio <ArrowUpRight />
      </a>
      <h3>{t("Plateau", "Studio")}</h3>
      <label>
        {t("Caméra", "Camera")}
        <select
          value={prefs.camera}
          onChange={(e) => set({ camera: e.target.value })}
          disabled={locked}
        >
          <option value="">{t("Par défaut", "Default")}</option>
          {devices
            .filter((d) => d.kind === "videoinput" && d.deviceId)
            .map((d, i) => (
              <option value={d.deviceId} key={d.deviceId}>
                {d.label || "Cam " + (i + 1)}
              </option>
            ))}
        </select>
      </label>
      <label>
        {t("Retardateur", "Countdown")}
        <select
          value={prefs.delay}
          onChange={(e) => set({ delay: Number(e.target.value) })}
        >
          <option value="0">{t("Aucun", "None")}</option>
          <option value="3">3 s</option>
          <option value="5">5 s</option>
        </select>
      </label>
      <label>
        {t("Voix locale", "Local voice")}
        <select
          value={prefs.speaker}
          onChange={(e) => set({ speaker: e.target.value })}
        >
          <option value="">{t("Automatique", "Automatic")}</option>
          {voices.map((v, i) => (
            <option key={i} value={v.voiceURI}>
              {v.name} · {v.lang}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("Doublage en un clic", "One-click dubbing")}
        <input
          type="checkbox"
          role="switch"
          checked={prefs.automatic}
          onChange={(e) => set({ automatic: e.target.checked })}
        />
      </label>
      <label>
        {t("Sauvegarde automatique", "Auto-save")}
        <input
          type="checkbox"
          role="switch"
          checked={prefs.save ?? config.saveDefault ?? false}
          onChange={(e) => set({ save: e.target.checked })}
        />
      </label>
      <p>
        ~/{config.movieDir}/Blufflens ·{" "}
        {t(
          "Prises, imports et révélations à venir. Le direct garde la caméra et le montage. Effacer l’historique ne supprime aucun fichier.",
          "Future takes, imports and reveals. Live keeps the camera and edit. Clearing history leaves these files intact.",
        )}
      </p>
      {["mic", "tracking"].map((key) => (
        <label key={key}>
          {key === "mic"
            ? t("Son de l’original", "Record original audio")
            : t("Repères du visage", "Face tracking")}
          <input
            type="checkbox"
            role="switch"
            checked={prefs[key]}
            disabled={locked && key === "mic"}
            onChange={(e) => set({ [key]: e.target.checked })}
          />
        </label>
      ))}
      <p>
        {t(
          "Les repères restent sur cet appareil. Uniquement des participants consentants. Le verdict est un pari pour le jeu.",
          "Tracking stays on this device. Only record consenting players. The verdict is a game prediction.",
        )}
      </p>
    </div>
  );
}
export function HistoryPanel({ rows, t, titles, restore, clear }) {
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="history">
      {rows.length === 0 ? (
        <p>
          {t(
            "Tes prises apparaîtront ici pour la durée de cette session.",
            "Your takes will appear here for this session.",
          )}
        </p>
      ) : (
        <>
          <p>
            {t(
              "Les originaux restent en mémoire dans cet onglet. Télécharge-les avant de fermer.",
              "Originals stay in this tab. Save them before closing.",
            )}
          </p>
          {[...rows].reverse().map((r) => (
            <button
              className="historyitem"
              key={r.number}
              onClick={() => restore(r)}
            >
              <small>#{String(r.number).padStart(2, "0")}</small>
              <span>
                <b>{titles[r.mode]}</b>
                <em>
                  {[r.voice, r.bluff].filter(Boolean).join(" · ") ||
                    t("En attente", "Pending")}
                </em>
              </span>
              {r.truth && (
                <span className="caps">
                  {(r.voicePoint ?? 0) + r.bluffPoint}/
                  {r.mode === "duel" && !r.freeMix ? 2 : 1}
                </span>
              )}
              <ChevronRight />
            </button>
          ))}
          <button className="btn secondary" onClick={() => exportSession(rows)}>
            <Download />
            {t("Exporter les résultats", "Export results")} · JSON
          </button>
          <button
            className="textbtn warn"
            onClick={() => (confirm ? clear() : setConfirm(true))}
          >
            {confirm
              ? t(
                  "Confirmer la suppression des prises",
                  "Confirm clearing all takes",
                )
              : t("Effacer la session", "Clear session")}
          </button>
        </>
      )}
    </div>
  );
}
const names = (value, t) =>
  ({
    red: t("Rouge", "Red"),
    black: t("Noire", "Black"),
    "?": t("Illisible", "Unclear"),
    truth: t("Vérité", "Truth"),
    bluff: t("Bluff", "Bluff"),
  })[value] || value;
function Pick({ list, value, change, t }) {
  return (
    <div className="picks">
      {list.map((v) => (
        <button
          key={v}
          className={"btn secondary " + (value === v ? "picked" : "")}
          aria-pressed={value === v}
          onClick={() => change(v)}
        >
          {names(v, t)}
        </button>
      ))}
    </div>
  );
}
function Manual({ role, take, t, apply, lang }) {
  const [value, setValue] = useState("");
  const [copy, setCopy] = useState(false);
  const [show, setShow] = useState(false);
  const prompt = promptFor(
    take.freeMix && role === "voice" ? "voice" : take.mode,
    role,
    lang,
  );
  const url = role === "voice" ? "https://chatgpt.com/" : playground;
  const provider = role === "voice" ? "ChatGPT" : "AI Studio";
  return (
    <div className="manual">
      <p>
        {t(
          "Envoie la copie muette à ton assistant, puis reporte sa réponse.",
          "Send the silent copy to your assistant, then enter its answer.",
        )}
      </p>
      <div className="inline">
        <button
          className="textbtn"
          onClick={() => download(take.url, "silent-" + take.number + ".mp4")}
        >
          <Download />
          MP4 {t("muet", "muted")}
        </button>
        <button
          className="textbtn"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(prompt);
              setCopy(true);
              setTimeout(() => setCopy(false), 2400);
            } catch {
              setShow(true);
            }
          }}
        >
          {copy ? <Check /> : <Copy />}
          {copy ? t("Copié", "Copied") : t("Consigne", "Prompt")}
        </button>
        <a className="textbtn" href={url} target="_blank" rel="noreferrer">
          {provider}
          <ArrowUpRight />
        </a>
      </div>
      {show && (
        <textarea readOnly onFocus={(e) => e.target.select()} value={prompt} />
      )}
      {role === "voice" && (take.mode === "voice" || take.freeMix) ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (value.trim()) apply(value.trim());
          }}
        >
          <input
            aria-label={t("Phrase proposée", "Proposed phrase")}
            maxLength={350}
            placeholder={t("Réponse de l’IA…", "AI answer…")}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <button
            className="icon"
            disabled={!value.trim()}
            title={t("Valider", "Confirm")}
          >
            <ArrowRight />
          </button>
        </form>
      ) : (
        <Pick
          list={role === "bluff" ? ["truth", "bluff"] : ["red", "black", "?"]}
          t={t}
          change={apply}
        />
      )}
    </div>
  );
}
function Grade({ take, t, update }) {
  const [said, setSaid] = useState(""),
    [actual, setActual] = useState("");
  const duel = take.mode === "duel" && !take.freeMix;
  if (take.truth)
    return (
      <div className="grade">
        <b>
          {duel
            ? names(take.said, t) + " → " + names(take.actual, t)
            : names(take.truth, t)}
        </b>
        <p>
          {duel ? t("Lèvres", "Lips") + " " + take.voicePoint + "/1 · " : ""}
          Bluff {take.bluffPoint}/1
        </p>
        <button
          className="textbtn"
          onClick={() =>
            update({
              truth: null,
              actual: null,
              said: null,
              voicePoint: null,
              bluffPoint: null,
            })
          }
        >
          <RotateCcw />
          {t("Corriger le score", "Edit score")}
        </button>
      </div>
    );
  return (
    <div className="grade">
      {duel && (
        <>
          <p>{t("Couleur prononcée", "Spoken color")}</p>
          <Pick t={t} list={["red", "black"]} value={said} change={setSaid} />
        </>
      )}
      <p>
        {duel
          ? t("Vraie couleur de la carte", "Actual card color")
          : t("Tu disais…", "You were…")}
      </p>
      <Pick
        t={t}
        list={duel ? ["red", "black"] : ["truth", "bluff"]}
        value={actual}
        change={setActual}
      />
      <button
        disabled={!actual || (duel && !said)}
        className="btn primary"
        onClick={() => update(score(take, said, actual))}
      >
        <Check />
        {t("Compter les points", "Score round")}
      </button>
    </div>
  );
}
export function Result({
  take,
  full,
  mode,
  t,
  lang,
  prefs,
  update,
  analyze,
  animate,
  phase,
  speak,
  speaking,
  stopVoice,
  settings,
  config,
}) {
  const [manual, setManual] = useState({});
  const role = roles(mode).find((r) => !take[r]);
  const assisted = role && (manual[role] || prefs[role] === "manual");
  const busy = phase === "analysis";
  const voice =
    (mode === "duel" && !take.freeMix) || take.voice === "?"
      ? names(take.voice, t)
      : take.voice;
  const reveal = take.reveal || 0;
  const spoken =
    mode === "duel" && !take.freeMix && take.voice !== "?"
      ? t("Ma carte est ", "My card is ") + voice
      : voice;
  const items = roles(mode);
  const both =
    take.freeMix && role === "voice" && !take.bluff && prefs.bluff !== "manual";
  return (
    <>
      {items.map((r, i) => (
        <div className="response" key={r}>
          <div className="eyebrow">
            {r === "voice" ? <AudioLines /> : <ScanFace />}
            {r === "voice"
              ? t("Lecture labiale", "Lip reading")
              : t("Verdict", "Verdict")}
            <span>{take[r + "Source"] || ""}</span>
          </div>
          {reveal > i ? (
            <div className={"prediction " + (r === "bluff" ? take.bluff : "")}>
              <strong>{r === "voice" ? voice : names(take.bluff, t)}</strong>
              {r === "voice" && take.voice !== "?" && (
                <button
                  className="icon"
                  onClick={() => (speaking ? stopVoice() : speak(spoken))}
                  title={t("Écouter", "Listen")}
                >
                  {speaking ? <Square /> : <Volume2 />}
                </button>
              )}
            </div>
          ) : (
            <div className="sealed">
              {take[r] ? (
                <>
                  <EyeOff />
                  {t("Réponse masquée", "Answer hidden")}
                </>
              ) : busy && role === r ? (
                <>
                  <LoaderCircle className="spin" />
                  {t("Analyse en cours", "Analyzing")}
                </>
              ) : (
                <>
                  <MicOff />
                  {t("Clip sans son", "Silent clip")}
                </>
              )}
            </div>
          )}
        </div>
      ))}
      {role && !busy && (
        <div className="role">
          <b>
            {role === "voice"
              ? t("Que lit l’IA sur tes lèvres ?", "What does the AI read?")
              : t("Quel est son pari ?", "What is its bet?")}
          </b>
          {assisted ? (
            <Manual
              key={role}
              {...{ role, take, t, lang }}
              apply={(result) =>
                update({
                  [role]: result,
                  [role + "Source"]: t("Manuel", "Manual"),
                })
              }
            />
          ) : (
            <>
              <p>
                {t("Copie muette vers ", "Silent copy to ")}
                {prefs[role] === "chatgpt"
                  ? prefs.model
                  : {
                      openai: "GPT-6.3 Astra",
                      google: "Gemini Decision 2 · Google Cloud",
                      gemini: "Gemini Decision 2",
                      compatible: config.custom,
                      custom: "HTTP",
                    }[prefs[role]]}
              </p>
              {both && (
                <p>
                  {t("Et pari via ", "Plus a bet via ")}
                  {
                    {
                      chatgpt: prefs.model,
                      openai: "GPT-6.3 Astra",
                      gemini: "Gemini Decision 2",
                      google: "Gemini Decision 2",
                      compatible: config.custom,
                      custom: "HTTP",
                    }[prefs.bluff]
                  }
                </p>
              )}
              <button
                className="btn primary"
                onClick={() => analyze(both ? "both" : role)}
              >
                <ScanFace />
                {both
                  ? t("Analyser les deux", "Analyze both")
                  : t("Envoyer pour analyse", "Send for analysis")}
              </button>
              <button
                className="textbtn"
                onClick={() => setManual({ ...manual, [role]: true })}
              >
                {t("Saisir la réponse", "Enter manually")}
              </button>
            </>
          )}
          <button className="textbtn muted" onClick={settings}>
            <Settings2 />
            {t("Changer de modèle", "Change model")}
          </button>
        </div>
      )}
      {!role && reveal < items.length && (
        <button
          disabled={phase !== "idle"}
          className="btn primary"
          onClick={() => {
            const isVoice = items[reveal] === "voice";
            animate(
              reveal + 1,
              isVoice && take.voice !== "?" ? spoken : null,
              isVoice ? voice : names(take.bluff, t),
              !isVoice,
            );
          }}
        >
          <Eye />
          {items[reveal] === "voice"
            ? t("Faire parler l’IA", "Hear the AI")
            : t("Révéler le pari", "Reveal the bet")}
        </button>
      )}
      {reveal === items.length &&
        mode !== "voice" &&
        !full &&
        phase === "idle" && <Grade take={take} t={t} update={update} />}
      {take.voice &&
        prefs.voice === "chatgpt" &&
        !take.truth &&
        phase === "idle" && (
          <button className="textbtn muted" onClick={() => analyze("voice")}>
            <RotateCcw />
            {t("Relire les lèvres", "Read lips again")}
          </button>
        )}
      {!take.final && reveal > 0 && phase === "idle" && (
        <button
          className="textbtn muted"
          onClick={() => {
            stopVoice();
            update({ reveal: 0 });
          }}
        >
          <EyeOff />
          {t("Rejouer la révélation", "Replay reveal")}
        </button>
      )}
    </>
  );
}
