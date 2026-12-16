import { Archive } from "./archive.mjs";
import { availableProjects, access } from "./google.mjs";
import http from "node:http";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { AppError, checkMuted, mute, withClip, limit } from "./media.mjs";
import { predict, config } from "./providers.mjs";

const types = {
  ".html": "text/html; charset=utf-8",
  ".woff2": "font/woff2",
  ".mjs": "text/javascript",
  ".js": "text/javascript",
  ".wasm": "application/wasm",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".task": "application/octet-stream",
};
export function createApp({
  env = process.env,
  site = new URL("./site/", import.meta.url),
  fetcher = fetch,
  idle = false,
  archive = new Archive(),
} = {}) {
  env = { ...env };
  let busy = 0,
    writes = 0,
    heartbeat = Date.now();
  const nonce = randomBytes(24).toString("base64url");
  const server = http.createServer(async (req, res) => {
    const origin = "http://127.0.0.1:" + req.socket.localPort;
    const send = (status, body, type = "application/json") => {
      res.writeHead(status, { "Content-Type": type });
      res.end(
        type === "application/json" &&
          !Buffer.isBuffer(body) &&
          typeof body !== "string"
          ? JSON.stringify(body)
          : body,
      );
    };
    res.setHeader("Permissions-Policy", "microphone=(), camera=(self)");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self' blob:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'",
    );
    if (req.headers.host !== origin.slice(7)) return send(403, {});
    const ac = new AbortController();
    res.once("close", () => {
      if (!res.writableEnded) ac.abort();
    });
    const signal = AbortSignal.any([ac.signal, AbortSignal.timeout(140000)]);
    let job = false,
      writing = false;
    try {
      const { pathname, searchParams: p } = new URL(req.url, origin);
      if (req.method === "GET") {
        const name = pathname === "/" ? "index.html" : pathname.slice(1);
        if (!/^(wasm\/)?[\w.-]+$/.test(name) || !types[extname(name)])
          return send(404, {});
        const file = await readFile(new URL(name, site)).catch(() => null);
        if (!file) return send(404, {});
        return send(
          200,
          name === "index.html"
            ? file.toString().replace("SESSION_NONCE", nonce)
            : file,
          types[extname(name)],
        );
      }
      if (
        req.method !== "POST" ||
        req.headers.origin !== origin ||
        req.headers["x-blufflens"] !== nonce
      )
        return send(403, {});
      heartbeat = Date.now();
      if (pathname === "/status") return send(200, config(env));
      if (pathname === "/google-projects") {
        return send(200, { projects: await availableProjects(signal) });
      }
      if (pathname === "/google-project") {
        const project = p.get("id");
        if (project) await access(project, signal);
        env.BLUFFLENS_SELECTED_PROJECT = project || undefined;
        return send(200, config(env));
      }
      const storing = [
        "/archive/open",
        "/archive/part",
        "/archive/event",
        "/archive/finish",
      ].includes(pathname);
      if (storing) {
        if (writes >= 12) return send(429, { error: "busy" });
        writing = true;
        writes++;
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > (pathname === "/archive/part" ? limit : 8192))
            throw new AppError("length");
          chunks.push(chunk);
        }
        const data = Buffer.concat(chunks);
        try {
          return send(200, await archive.route(pathname, p, data));
        } catch (e) {
          throw new AppError(e.message === "space" ? "space" : "archive");
        }
      }
      if (!["/mute", "/predict", "/live"].includes(pathname))
        return send(404, {});
      if (busy >= (pathname === "/live" ? 4 : 3))
        return send(429, { error: "busy" });
      job = true;
      busy++;
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > (pathname === "/live" ? 2400000 : limit))
          throw new AppError("length");
        chunks.push(chunk);
      }
      const data = Buffer.concat(chunks);
      if (!data.length) throw new AppError("media");
      if (pathname === "/mute")
        return send(200, await mute(data, signal), "video/mp4");
      if (p.get("mode") !== "bluff" || p.get("role") !== "bluff")
        throw new AppError("unsupported");
      const live = pathname === "/live";
      const call = (clip) =>
        predict({
          env,
          clip,
          data,
          live,
          order: p.get("compare"),
          lang: p.get("lang"),
          provider: p.get("provider"),
          fetcher,
        });
      const answer = live
        ? await call({
            signal: AbortSignal.any([signal, AbortSignal.timeout(18000)]),
          })
        : await withClip(data, signal, (clip) => {
            checkMuted(clip);
            return call(clip);
          });
      send(200, answer);
    } catch (e) {
      if (!res.destroyed)
        send(400, { error: e instanceof AppError ? e.message : "service" });
    } finally {
      if (job) busy--;
      if (writing) writes--;
    }
  });
  if (idle) {
    const timer = setInterval(() => {
      if (!busy && !writes && Date.now() - heartbeat > 300000) server.close();
    }, 30000);
    server.on("close", () => clearInterval(timer));
  }
  return server;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const open = process.argv.includes("--open");
  const server = createApp({ idle: open });
  server.listen(0, "127.0.0.1", () => {
    const url = "http://127.0.0.1:" + server.address().port;
    console.log("Blufflens · " + url);
    if (open) {
      const cmd =
        process.platform === "darwin"
          ? "open"
          : process.platform === "win32"
            ? "rundll32.exe"
            : "xdg-open";
      const args =
        process.platform === "win32"
          ? ["url.dll,FileProtocolHandler", url]
          : [url];
      spawn(cmd, args, { stdio: "ignore", windowsHide: true })
        .on("error", () => console.log("Open this address in a browser."))
        .unref();
    }
  });
}
