export async function api(path, body, signal) {
  const res = await fetch("/" + path, {
    method: "POST",
    body,
    signal,
    headers: {
      "X-Blufflens": document.querySelector("meta[name=session]").content,
    },
  });
  if (!res.ok) throw new Error((await res.json()).error || "service");
  return path === "mute" ? res.blob() : res.json();
}
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export function download(url, name) {
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
}
export function exportSession(rows) {
  const blob = new Blob(
    [
      JSON.stringify(
        rows.map(({ url, original, ...r }) => r),
        null,
        2,
      ),
    ],
    { type: "application/json" },
  );
  const u = URL.createObjectURL(blob);
  download(u, "blufflens-" + Date.now() + ".json");
  setTimeout(() => URL.revokeObjectURL(u), 30000);
}
export function release(take) {
  if (!take) return;
  URL.revokeObjectURL(take.url);
  URL.revokeObjectURL(take.original);
}
export const playground =
  "https://aistudio.google.com/apps/bundled/gemini-decisions-api-playground?fullscreenApplet=true";
export function record(stream, finish, fail) {
  const mimeType = [
    "video/webm;codecs=vp8,opus",
    "video/webm",
    "video/mp4",
  ].find((t) => MediaRecorder.isTypeSupported(t));
  const r = new MediaRecorder(stream, {
    ...(mimeType ? { mimeType } : {}),
    videoBitsPerSecond: 4800000,
  });
  const chunks = [];
  r.ondataavailable = (e) => {
    if (e.data?.size) chunks.push(e.data);
  };
  r.onstop = () => {
    if (r.broken || !chunks.length) return fail();
    finish(new Blob(chunks, { type: chunks[0].type || r.mimeType }));
  };
  r.onerror = () => {
    r.broken = true;
  };
  r.start();
  return r;
}
export const message = (reason, t) => {
  const errors = {
    NotAllowedError: t(
      "Accès refusé. Autorise la caméra dans ton navigateur ou importe un fichier.",
      "Access denied. Allow the camera in your browser or import a clip.",
    ),
    NotFoundError: t(
      "Caméra introuvable. Tu peux importer une vidéo.",
      "No camera found. Import a video instead.",
    ),
    NotReadableError: t(
      "Caméra occupée. Ferme les autres apps vidéo.",
      "Camera in use. Close other video apps.",
    ),
    camera: t(
      "Caméra indisponible. Importe un clip.",
      "Camera unavailable. Import a clip.",
    ),
    recording: t(
      "Prise interrompue. Vérifie la caméra et réessaie.",
      "Recording interrupted. Check the camera and try again.",
    ),
    length: t(
      "Clip trop long ou trop lourd. Maximum 15 s et 80 Mo.",
      "Clip too long or too large. Limit 15 s and 80 MB.",
    ),
    media: t(
      "Clip illisible. Essaie un MP4, MOV ou WebM de 1 à 15 s.",
      "Unreadable clip. Try a 1–15 s MP4, MOV or WebM.",
    ),
    tool: t(
      "FFmpeg ou FFprobe introuvable. Relance après installation.",
      "FFmpeg or FFprobe missing. Relaunch after installation.",
    ),
    mute: t(
      "La piste vidéo muette est invalide. Reprends la prise.",
      "Invalid silent clip. Record again.",
    ),
    auth: t(
      "Connexion expirée ou indisponible. Vérifie les réglages.",
      "Connection expired or unavailable. Check settings.",
    ),
    denied: t(
      "Accès refusé par le modèle. Vérifie le forfait et le projet.",
      "Access denied by the model. Check your plan and project.",
    ),
    quota: t(
      "Quota atteint. Réessaie plus tard ou passe en manuel.",
      "Quota reached. Try later or switch to manual.",
    ),
    unseen: t(
      "Le modèle n’a demandé aucune image. Essaie le transfert manuel.",
      "The model requested no frames. Try manual transfer.",
    ),
    unsupported: t(
      "Ce service a refusé la vidéo. Essaie le transfert manuel.",
      "Video request rejected. Try manual transfer.",
    ),
    format: t(
      "Réponse inattendue. Relance ou saisis le résultat.",
      "Unexpected response. Retry or enter the result.",
    ),
    model: t(
      "Choisis un modèle disponible dans les réglages.",
      "Choose an available model in settings.",
    ),
    endpoint: t(
      "L’adresse distante doit utiliser HTTPS.",
      "Remote endpoints require HTTPS.",
    ),
    provider: t(
      "Analyse interrompue. Réessaie ou passe en manuel.",
      "Analysis interrupted. Retry or switch to manual.",
    ),
    voice: t(
      "Aucune voix disponible. Vérifie les voix système.",
      "No voice available. Check system voices.",
    ),
    busy: t(
      "Une autre analyse est en cours. Réessaie dans un instant.",
      "Another analysis is running. Try again shortly.",
    ),
    service: t(
      "Connexion impossible. Vérifie le lanceur et réessaie.",
      "Could not connect. Check the launcher and retry.",
    ),
  };
  return errors[reason] || errors.service;
};
