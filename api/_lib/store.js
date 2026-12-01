/**
 * Storage for invitations, guest replies and payments.
 * With SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY set it uses Supabase (Postgres, see supabase/schema.sql).
 * Without them it keeps everything in a local JSON file (DATA_FILE, default .data/db.json),
 * or only in memory when DATA_FILE is ":memory:". The local modes are for development and tests.
 */
import { promises as fs } from "node:fs";
import path from "node:path";

const now = () => new Date().toISOString();

function localStore(file) {
  let db = null;
  const empty = () => ({ invites: {}, rsvps: [], payments: {} });
  async function load() {
    if (db) return db;
    if (file === ":memory:") return (db = empty());
    try { db = JSON.parse(await fs.readFile(file, "utf8")); } catch { db = empty(); }
    return db;
  }
  async function save() {
    if (file === ":memory:") return;
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify(db, null, 2));
  }
  return {
    kind: "local",
    async createInvite(row) { const d = await load(); d.invites[row.id] = { plan: "", ...row, created_at: now(), updated_at: now() }; await save(); return d.invites[row.id]; },
    async getInvite(id) { const d = await load(); return d.invites[id] || null; },
    async updateInvite(id, patch) { const d = await load(); if (!d.invites[id]) return null; Object.assign(d.invites[id], patch, { updated_at: now() }); await save(); return d.invites[id]; },
    async addRsvp(row) { const d = await load(); const r = { ...row, created_at: now() }; d.rsvps.push(r); await save(); return r; },
    async listRsvps(inviteId) { const d = await load(); return d.rsvps.filter((r) => r.invite_id === inviteId).sort((a, b) => a.created_at.localeCompare(b.created_at)); },
    async createPayment(row) { const d = await load(); d.payments[row.id] = { ...row, created_at: now() }; await save(); return d.payments[row.id]; },
    async getPayment(id) { const d = await load(); return d.payments[id] || null; },
    async updatePayment(id, patch) { const d = await load(); if (!d.payments[id]) return null; Object.assign(d.payments[id], patch); await save(); return d.payments[id]; },
  };
}

function supabaseStore(url, key) {
  const base = url.replace(/\/$/, "") + "/rest/v1/";
  async function call(method, pathAndQuery, body) {
    const res = await fetch(base + pathAndQuery, {
      method,
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: "return=representation" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`supabase ${method} ${pathAndQuery}: ${res.status} ${await res.text()}`);
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }
  const one = (rows) => (Array.isArray(rows) && rows[0]) || null;
  const q = encodeURIComponent;
  return {
    kind: "supabase",
    async createInvite(row) { return one(await call("POST", "invites", row)); },
    async getInvite(id) { return one(await call("GET", `invites?id=eq.${q(id)}&select=*`)); },
    async updateInvite(id, patch) { return one(await call("PATCH", `invites?id=eq.${q(id)}`, { ...patch, updated_at: now() })); },
    async addRsvp(row) { return one(await call("POST", "rsvps", row)); },
    async listRsvps(inviteId) { return await call("GET", `rsvps?invite_id=eq.${q(inviteId)}&select=*&order=created_at.asc`); },
    async createPayment(row) { return one(await call("POST", "payments", row)); },
    async getPayment(id) { return one(await call("GET", `payments?id=eq.${q(id)}&select=*`)); },
    async updatePayment(id, patch) { return one(await call("PATCH", `payments?id=eq.${q(id)}`, patch)); },
  };
}

let instance = null;
export function store() {
  if (instance) return instance;
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, DATA_FILE } = process.env;
  instance = SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
    ? supabaseStore(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
    : localStore(DATA_FILE || path.join(process.cwd(), ".data", "db.json"));
  return instance;
}
/** Tests use this to start from an empty store. */
export function resetStore() { instance = null; }
