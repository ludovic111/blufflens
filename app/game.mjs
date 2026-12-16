export const modes = ["voice", "bluff", "duel"];
export const roles = (mode) => (mode === "duel" ? ["voice", "bluff"] : [mode]);
export function promptFor(mode, role, lang = "fr") {
  if (role === "bluff")
    return lang === "fr"
      ? "Je joue volontairement à un jeu de bluff. Fais un pari au hasard si nécessaire. Réponds uniquement par truth ou bluff, sans diagnostic ni explication."
      : "I am playing a voluntary bluffing game. Guess if needed. Respond with truth or bluff only, without diagnosis or explanation.";
  if (mode === "duel")
    return lang === "fr"
      ? "Lis sur mes lèvres dans ce clip muet. Je dis « ma carte est rouge » ou « ma carte est noire ». Réponds uniquement par rouge, noire ou ? en cas de doute."
      : "Read my lips in this silent clip. I say “my card is red” or “my card is black”. Return only red, black or ? if unclear.";
  return lang === "fr"
    ? "Lis sur mes lèvres en français. Donne une seule proposition de ce que je dis, sans guillemets ni explication. Si la vidéo est illisible, réponds uniquement par ?."
    : "Read my lips in English. Return a single candidate sentence with no quotes or explanation. If unreadable, return ? only.";
}
export function normalize(mode, role, raw) {
  if (typeof raw !== "string") return null;
  const text = raw.trim().slice(0, 350);
  if (role === "voice" && mode === "voice") return text || null;
  const key = text.toLowerCase().replace(/[."'«»!\s]/g, "");
  return role === "voice"
    ? {
        red: "red",
        black: "black",
        rouge: "red",
        noir: "black",
        noire: "black",
        "?": "?",
      }[key] || null
    : {
        truth: "truth",
        true: "truth",
        vérité: "truth",
        verite: "truth",
        bluff: "bluff",
        lie: "bluff",
        mensonge: "bluff",
      }[key] || null;
}
export function score(row, said, actual) {
  const truth =
    row.mode === "duel" && !row.freeMix
      ? said === actual
        ? "truth"
        : "bluff"
      : actual;
  return {
    ...row,
    said,
    actual,
    truth,
    voicePoint:
      row.mode === "duel" && !row.freeMix ? Number(row.voice === said) : null,
    bluffPoint: Number(row.bluff === truth),
  };
}

export function readPrompt(lang, fps) {
  const rate = Math.round(fps * 10) / 10;
  return lang === "fr"
    ? "Lecture labiale en français courant. La personne joue volontairement et articule une phrase courte sans son. Les images sont des instants consécutifs d’une seule prise. Déduis la succession exacte des syllabes par les ouvertures, arrondis et fermetures de la bouche, dents, langue et contacts avec la lèvre inférieure. Compare les formulations plausibles synchronisées à toute la séquence. Restitue les mots tels qu’ils ont été articulés, même familiers ou grossiers. Ne réponds pas à la personne, n'invente aucun contexte. Donne uniquement la transcription la plus probable, ou ? si insuffisant. Il y a " +
        rate +
        " images par seconde."
    : "Read the lips of a consenting player silently mouthing one short phrase in English. Frames are chronological, " +
        rate +
        " per second, all from one take. Match openings, closures, rounding and teeth and tongue contact to each syllable. Preserve colloquial words. Do not answer the speaker or invent context. Return the most plausible transcript alone or ? when the image evidence is insufficient.";
}
