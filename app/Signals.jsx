import { percent } from "./profile.mjs";
import React from "react";
import { cueLabels, names, regions } from "./face.mjs";
export function BetDetails({ stats, t }) {
  if (!stats || (stats.confidence == null && !stats.cue && !stats.comparison))
    return null;
  const { confidence, probabilities, cue } = stats;
  return (
    <div className="betDetails">
      {confidence != null && (
        <div className="betRow">
          <span>{t("Confiance du pari", "Bet confidence")}</span>
          <strong>{percent(confidence, t)}</strong>
        </div>
      )}
      {probabilities && (
        <>
          <div className="oddsBar" aria-hidden="true">
            <i style={{ transform: "scaleX(" + probabilities.truth + ")" }} />
          </div>
          <div className="betRow oddsLabels">
            <span>
              {t("Vérité", "Truth")} {percent(probabilities.truth, t)}
            </span>
            <span>Bluff {percent(probabilities.bluff, t)}</span>
          </div>
        </>
      )}
      {stats.uncertain && (
        <div className="explain">
          {stats.uncertain === "similar"
            ? t(
                "Exemples trop proches. Relance le direct pour les refaire.",
                "References too similar. Restart live to try again.",
              )
            : stats.uncertain === "missing"
              ? t("Poids du modèle indisponible.", "Model weight unavailable.")
              : t("Moins de 55 % · hors score", "Under 55% · unscored")}
        </div>
      )}
      {cueLabels[cue] && (
        <div className="cue">
          <span>{t("Gemini observe", "Gemini observes")}</span>{" "}
          {t(...cueLabels[cue])}
        </div>
      )}
      {stats.comparison && <Evidence stats={stats} t={t} />}
    </div>
  );
}
function Evidence({ stats, t }) {
  const { samples, regions, channels, geometry } = stats.comparison;
  const x = samples[2];
  const name = (k) =>
    k === "gaze"
      ? t("Regard", "Gaze")
      : k === "head"
        ? t("Posture", "Head pose")
        : t(...names[k]);
  return (
    <details className="evidence">
      <summary>
        <span>
          {stats.basis
            ? t("Indice", "Cue") + " · " + name(stats.basis)
            : t("Données", "Data")}
        </span>
        <small>
          {x.frames} {t("images", "frames")} · {x.fps} fps
        </small>
      </summary>
      <p>
        {channels} {t("canaux", "channels")} · {geometry}{" "}
        {t("mesures géométriques", "geometric measures")} · {x.ms} ms
      </p>
      <div className="distances">
        <span>{t("Écart", "Distance")}</span>
        <span>{t("Vérité", "Truth")}</span>
        <span>Bluff</span>
        {regions.map((r) => (
          <React.Fragment key={r.name}>
            <span className={stats.basis === r.name ? "basis" : ""}>
              {name(r.name)}
            </span>
            <span>{r.truth}</span>
            <span>{r.bluff}</span>
          </React.Fragment>
        ))}
      </div>
      <p>
        {t(
          "Un écart plus petit indique un mouvement plus proche de cet exemple. Ce n’est pas un pourcentage.",
          "Smaller distances mean closer movement to that example. Values are distances, not percentages.",
        )}
      </p>
      <p>
        {t("Clignements complets", "Full blinks")} · {x.blinks.length}
        {x.blinks.length
          ? " (" + x.blinks.map((b) => b[1] + " ms").join(", ") + ")"
          : ""}
      </p>
    </details>
  );
}
function Trace({ trail, k }) {
  const last = trail.at(-1)?.time || 0;
  const pts = trail
    .filter((s) => s.levels)
    .map((s) => [
      Math.round(118 - (last - s.time) / 45),
      Math.round(20 - 18 * s.levels[k]),
    ]);
  return (
    <svg aria-hidden="true" viewBox="0 0 120 22" preserveAspectRatio="none">
      <path d="M0 20H120" stroke="currentColor" strokeOpacity=".17" />
      {pts.length > 0 && (
        <>
          <polyline
            points={pts.map((p) => p.join(",")).join(" ")}
            vectorEffect="non-scaling-stroke"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <circle
            cx={pts.at(-1)[0]}
            cy={pts.at(-1)[1]}
            r="1.9"
            fill="currentColor"
          />
        </>
      )}
    </svg>
  );
}
export function Signals({ reading, t }) {
  return (
    <div className="signals">
      <div className="caps signalTop">
        <span>{t("Activité faciale", "Facial activity")}</span>
        <span>
          {reading ? reading.landmarks + " " + t("points", "points") : "—"}
        </span>
      </div>
      {regions.map((key) => {
        const level = reading?.levels?.[key];
        return (
          <div key={key} className={"signalRow " + (level > 0.45 ? "lit" : "")}>
            <span>{t(...names[key])}</span>
            <Trace trail={reading?.trail || []} k={key} />
            <b>{level != null ? Math.round(level * 100) : "—"}</b>
          </div>
        );
      })}
      <div className="signalFoot">
        <span>
          {t("Clignements", "Blinks")}{" "}
          <b>{reading?.levels ? reading.blinks : "—"}</b>
        </span>
        <span>
          {t("Inclinaison", "Tilt")} <b>{reading ? reading.tilt + "°" : "—"}</b>
        </span>
      </div>
    </div>
  );
}
