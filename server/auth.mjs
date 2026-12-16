import { randomUUID, randomBytes, createHash } from "node:crypto";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { AppError } from "./media.mjs";

const issuer = "https://auth.openai.com";
const resource = "https://api.openai.com/v1";
const keys = createRemoteJWKSet(new URL(issuer + "/.well-known/jwks.json"));
const opaque = () => randomBytes(32).toString("base64url");
const scope =
  "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";

// Only the public registration and random installation ID survive app exit.
export class Account {
  constructor(dir = join(homedir(), ".blufflens")) {
    this.dir = dir;
    this.file = join(dir, "registration.json");
  }
  async save() {
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    const path = this.file + "." + randomUUID();
    await writeFile(path, JSON.stringify(this.reg), { mode: 0o600 });
    await rename(path, this.file);
  }
  async begin(origin, newUser = false) {
    if (!this.reg) {
      try {
        this.reg = JSON.parse(await readFile(this.file, "utf8"));
      } catch (e) {
        if (e.code !== "ENOENT") throw e;
      }
      if (!this.reg?.host) {
        this.reg = { host: "urn:uuid:" + randomUUID() };
        await this.save();
      }
    }
    const previous = newUser ? null : this.reg.id;
    const pending = {
      state: opaque(),
      nonce: opaque(),
      verifier: opaque(),
      previous,
      redirect: origin + "/auth/callback",
      deadline: Date.now() + 300000,
    };
    this.pending = pending;
    this.failure = false;
    const params = new URLSearchParams({
      client_id: previous || "dynamic_agent_client",
      ...(previous ? {} : { agent_name_hint: "Blufflens" }),
      ext_agent_host_id: this.reg.host,
      response_type: "code",
      redirect_uri: pending.redirect,
      scope,
      resource,
      state: pending.state,
      nonce: pending.nonce,
      code_challenge_method: "S256",
      code_challenge: createHash("sha256")
        .update(pending.verifier)
        .digest("base64url"),
    });
    return issuer + "/api/accounts/authorize?" + params;
  }
  async finish(params, fetcher = fetch, jwks = keys) {
    const p = this.pending;
    if (!p || p.state !== params.get("state") || p.deadline < Date.now())
      throw new AppError("oauth");
    this.pending = null;
    const attempt = Symbol();
    this.attempt = attempt;
    const id = params.get("client_id") || p.previous;
    const code = params.get("code");
    this.failure = true;
    if (
      !code ||
      !id ||
      id === "dynamic_agent_client" ||
      (p.previous && id !== p.previous) ||
      params.has("error")
    )
      throw new AppError("oauth");
    const result = await fetcher(issuer + "/api/accounts/oauth/token", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(18000),
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: id,
        code,
        code_verifier: p.verifier,
        redirect_uri: p.redirect,
        resource,
      }),
    });
    if (!result.ok) throw new AppError("oauth");
    const tokens = await result.json();
    const { payload } = await jwtVerify(tokens.id_token, jwks, {
      issuer,
      audience: id,
      algorithms: ["RS256", "ES256"],
      requiredClaims: ["exp", "sub", "nonce"],
    });
    if (
      !payload.sub ||
      payload.nonce !== p.nonce ||
      !tokens.access_token ||
      !(tokens.expires_in > 0) ||
      !tokens.scope?.split(" ").includes("chatgpt.tokens.use.direct")
    )
      throw new AppError("oauth");
    const res = await fetcher(resource + "/models", {
      headers: { Authorization: "Bearer " + tokens.access_token },
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) throw new AppError("oauth");
    const data = await res.json();
    const models = (data.models || [])
      .filter((m) => m.visibility === "list")
      .map(({ slug, display_name }) => ({
        id: slug,
        name: display_name || slug,
      }));
    if (this.attempt !== attempt || !models.length) throw new AppError("oauth");
    this.reg.id = id;
    await this.save();
    if (this.attempt !== attempt) throw new AppError("oauth");
    this.session = {
      token: tokens.access_token,
      expires: Date.now() + tokens.expires_in * 1000 - 30000,
      models,
    };
    this.failure = false;
  }
  get active() {
    return this.session?.expires > Date.now() ? this.session : null;
  }
  logout() {
    this.pending = null;
    this.attempt = null;
    this.session = null;
    this.failure = false;
  }
}
