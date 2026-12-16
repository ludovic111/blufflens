import React from "react";
import { cueLabels, names, regions } from "./face.mjs";
export function BetDetails({ stats, t }) {
  if (!stats || (stats.confidence == null && !stats.cue)) return null;
  const { confidence, probabilities, cue } = stats;
  return (
    <div className="betDetails">
      {confidence != null && (
        <div className="betRow">
          <span>{t("Confiance du pari", "Bet confidence")}</span>
          <strong>{Math.round(confidence * 100)}%</strong>
        </div>
      )}
      {probabilities && (
        <>
          <div className="oddsBar" aria-hidden="true">
            <i style={{ transform: "scaleX(" + probabilities.truth + ")" }} />
          </div>
          <div className="betRow oddsLabels">
            <span>
              {t("Vérité", "Truth")} {Math.round(probabilities.truth * 100)}%
            </span>
            <span>Bluff {Math.round(probabilities.bluff * 100)}%</span>
          </div>
        </>
      )}
      {cueLabels[cue] && (
        <div className="cue">
          <span>{t("Gemini observe", "Gemini observes")}</span>{" "}
          {t(...cueLabels[cue])}
        </div>
      )}
    </div>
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
