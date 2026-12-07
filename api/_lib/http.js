import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

export function fail(res, status, code, message) {
  send(res, status, { error: code, message });
}

/** Reads the request body as JSON or form data. Vercel may have parsed it already. */
export async function readBody(req, limit = 32_000) {
  if (req.body !== undefined && req.body !== null && typeof req.body !== "string" && !Buffer.isBuffer(req.body)) return req.body;
  let raw = typeof req.body === "string" ? req.body : Buffer.isBuffer(req.body) ? req.body.toString("utf8") : null;
  if (raw === null) {
    raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > limit) throw Object.assign(new Error("too_large"), { status: 413 });
    }
  }
  if (raw.length > limit) throw Object.assign(new Error("too_large"), { status: 413 });
  const type = String(req.headers["content-type"] || "");
  if (type.includes("application/x-www-form-urlencoded")) return Object.fromEntries(new URLSearchParams(raw));
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { throw Object.assign(new Error("bad_json"), { status: 400 }); }
}

const B62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
export function newId(len = 10) {
  const bytes = randomBytes(len * 2);
  let out = "";
  for (let i = 0; out.length < len && i < bytes.length; i++) if (bytes[i] < 248) out += B62[bytes[i] % 62];
  return out.length === len ? out : newId(len);
}
export const newToken = () => randomBytes(24).toString("base64url");
export const hashToken = (token) => createHash("sha256").update(String(token)).digest("hex");

export function tokenMatches(token, hash) {
  if (!token || !hash) return false;
  const a = Buffer.from(hashToken(token), "hex"), b = Buffer.from(String(hash), "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export function bearer(req) {
  const h = String(req.headers.authorization || "");
  return h.startsWith("Bearer ") ? h.slice(7).trim() : "";
}

export function baseUrl(req) {
  if (process.env.PUBLIC_BASE_URL) return process.env.PUBLIC_BASE_URL.replace(/\/$/, "");
  const proto = String(req.headers["x-forwarded-proto"] || "http").split(",")[0];
  return `${proto}://${req.headers["x-forwarded-host"] || req.headers.host}`;
}

/** Small in-memory limiter per key. Best effort: each serverless instance has its own memory. */
const hits = new Map();
export function rateLimited(key, max, windowMs) {
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) hits.clear();
  return list.length > max;
}
export const clientIp = (req) => String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "?").split(",")[0].trim();

export function handle(methods) {
  return async (req, res) => {
    const fn = methods[req.method];
    if (!fn) { res.setHeader("Allow", Object.keys(methods).join(", ")); return fail(res, 405, "method_not_allowed", "Deze actie wordt niet ondersteund."); }
    try { await fn(req, res); }
    catch (e) {
      if (e && e.publicMessage) { console.error(e.message); return fail(res, e.status || 500, e.code || "server_error", e.publicMessage); }
      if (e && e.status) return fail(res, e.status, e.message, e.message === "too_large" ? "Het verzoek is te groot." : "Het verzoek klopt niet.");
      console.error(e);
      fail(res, 500, "server_error", "Er ging iets mis op de server. Probeer het zo nog eens.");
    }
  };
}
