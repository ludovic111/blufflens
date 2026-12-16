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
export function download(url, name) {
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
}
// Recording both live feeds in HD can stall the Windows browser video encoders.
export function cameraTarget(live, save, platform) {
  const compact = live && save && /^Win/i.test(platform);
  return {
    width: { ideal: compact ? 640 : 1280 },
    height: { ideal: compact ? 360 : 720 },
    frameRate: { ideal: compact ? 18 : 30 },
  };
}
export function record(stream, finish, fail) {
  const mimeType = ["video/webm;codecs=vp8", "video/webm", "video/mp4"].find(
    (t) => MediaRecorder.isTypeSupported(t),
  );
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
    face: t(
      "Aucun visage net dans cette vidéo. Cadre ton visage et refais une prise.",
      "No clear face in this video. Center your face and try another clip.",
    ),
    archive: t(
      "Sauvegarde incomplète. Vérifie les fichiers et l’espace disque.",
      "Incomplete save. Check your files and disk space.",
    ),
    space: t(
      "Espace disque insuffisant. Direct interrompu.",
      "Insufficient disk space. Live stopped.",
    ),
    tracking: t(
      "Le suivi du visage a échoué. Rouvre la caméra.",
      "Face tracking failed. Reopen the camera.",
    ),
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
    quota: t("Quota atteint. Réessaie plus tard.", "Quota reached. Try later."),
    unsupported: t("Ce service a refusé la vidéo.", "Video request rejected."),
    format: t("Réponse inattendue. Relance.", "Unexpected response. Retry."),
    model: t(
      "Choisis un modèle disponible dans les réglages.",
      "Choose an available model in settings.",
    ),
    endpoint: t(
      "L’adresse distante doit utiliser HTTPS.",
      "Remote endpoints require HTTPS.",
    ),
    provider: t(
      "Analyse interrompue. Réessaie.",
      "Analysis interrupted. Retry.",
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

export async function openArchive(mode) {
  const { id, name } = await api("archive/open?mode=" + mode);
  return {
    name,
    event: (e) => api("archive/event?id=" + id, JSON.stringify(e)),
    part: (file, index, blob) =>
      api("archive/part?" + new URLSearchParams({ id, file, index }), blob),
    finish: (file) =>
      api("archive/finish?" + new URLSearchParams({ id, file })),
  };
}

export async function saveTake(row, raw, muted) {
  const a = await openArchive(row.mode);
  await Promise.all([
    a.part("original." + row.ext, 0, raw),
    a.part("silent.mp4", 0, muted),
    a.event({ type: "take", number: row.number, mode: row.mode }),
  ]);
  return a;
}
export function film(archive, key, stream, fail) {
  const type = ["video/webm;codecs=vp8", "video/webm", "video/mp4"].find((t) =>
    MediaRecorder.isTypeSupported(t),
  );
  const recorder = new MediaRecorder(stream, {
    ...(type ? { mimeType: type } : {}),
    videoBitsPerSecond: 7500000,
  });
  const file = key + (recorder.mimeType.includes("mp4") ? ".mp4" : ".webm");
  let queue = Promise.resolve(),
    idx = 0,
    broken = false,
    backlog = 0;
  const failed = (e) => {
    if (!broken) {
      broken = true;
      fail(e);
    }
  };
  const finished = new Promise((resolve, reject) => {
    recorder.ondataavailable = ({ data }) => {
      if (!data.size || broken) return;
      backlog += data.size;
      if (backlog > 48000000) return failed(Error("archive"));
      queue = queue
        .then(async () => {
          if (broken) return;
          await archive.part(file, idx++, data);
          backlog -= data.size;
        })
        .catch(failed);
    };
    recorder.onerror = () => failed(Error("recording"));
    recorder.onstop = () =>
      queue
        .then(() => {
          if (broken || !idx) throw Error("archive");
          return archive.finish(file);
        })
        .then(resolve, reject);
  });
  finished.catch(() => {});
  recorder.start(900);
  return () => {
    if (recorder.state !== "inactive") recorder.stop();
    return finished;
  };
}
export const playground =
  "https://aistudio.google.com/apps/bundled/gemini-decisions-api-playground?fullscreenApplet=true";
