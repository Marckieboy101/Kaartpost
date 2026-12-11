/**
 * Storage for invitations, guest replies and payments.
 * With SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY set it uses Supabase (Postgres, see supabase/schema.sql).
 * Without them it keeps everything in a local JSON file (DATA_FILE, default .data/db.json),
 * or only in memory when DATA_FILE is ":memory:". The local modes are for development and tests.
 */
import { promises as fs } from "node:fs";
import path from "node:path";

const now = () => new Date().toISOString();
/** A guest Pixelgroet emailed: opened_at is set when they open their personal link, rsvp_id/coming once they reply. */
const GUEST_DEFAULTS = { opened_at: null, rsvp_id: "", coming: null, replied_at: null, reminded_at: null, reminders: 0 };

function localStore(file) {
  let db = null;
  const empty = () => ({ invites: {}, rsvps: [], payments: {}, guests: {} });
  async function load() {
    if (db) return db;
    if (file === ":memory:") return (db = empty());
    try { db = JSON.parse(await fs.readFile(file, "utf8")); } catch { db = empty(); }
    db.guests ||= {};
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
    async claimPaid(id) { const d = await load(); const p = d.payments[id]; if (!p || p.status === "paid") return false; p.status = "paid"; await save(); return true; },
    async listPayments(inviteId) { const d = await load(); return Object.values(d.payments).filter((p) => p.invite_id === inviteId).sort((a, b) => b.created_at.localeCompare(a.created_at)); },
    async addGuest(row) { const d = await load(); d.guests[row.id] = { ...GUEST_DEFAULTS, ...row, created_at: now() }; await save(); return d.guests[row.id]; },
    async getGuest(id) { const d = await load(); return d.guests[id] || null; },
    async listGuests(inviteId) { const d = await load(); return Object.values(d.guests).filter((g) => g.invite_id === inviteId).sort((a, b) => a.created_at.localeCompare(b.created_at)); },
    async updateGuest(id, patch) { const d = await load(); if (!d.guests[id]) return null; Object.assign(d.guests[id], patch); await save(); return d.guests[id]; },
    async upcomingInvites(from, to) { const d = await load(); return Object.values(d.invites).filter((i) => i.plan && (i.remind_days ?? 3) > 0 && !i.reminder_sent_at && i.data?.d >= from && i.data?.d <= to); },
    async claimReminder(id) { const d = await load(); const i = d.invites[id]; if (!i || i.reminder_sent_at) return false; i.reminder_sent_at = now(); await save(); return true; },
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
    /** Sets status to paid only if it was not paid yet; true when this call made the change. */
    async claimPaid(id) { const rows = await call("PATCH", `payments?id=eq.${q(id)}&status=neq.paid`, { status: "paid" }); return Array.isArray(rows) && rows.length > 0; },
    async listPayments(inviteId) { return await call("GET", `payments?invite_id=eq.${q(inviteId)}&select=*&order=created_at.desc&limit=20`); },
    async addGuest(row) { return one(await call("POST", "guests", row)); },
    async getGuest(id) { return one(await call("GET", `guests?id=eq.${q(id)}&select=*`)); },
    async listGuests(inviteId) { return await call("GET", `guests?invite_id=eq.${q(inviteId)}&select=*&order=created_at.asc`); },
    async updateGuest(id, patch) { return one(await call("PATCH", `guests?id=eq.${q(id)}`, patch)); },
    /** Paid invitations with automatic reminders on, not reminded yet, whose date (data.d, YYYY-MM-DD) is between from and to. */
    async upcomingInvites(from, to) { return await call("GET", `invites?plan=neq.&remind_days=gt.0&reminder_sent_at=is.null&data->>d=gte.${q(from)}&data->>d=lte.${q(to)}&select=*&limit=200`); },
    /** Marks the automatic reminder as sent, only if it was not yet; true when this call made the change (so two runs never both send). */
    async claimReminder(id) { const rows = await call("PATCH", `invites?id=eq.${q(id)}&reminder_sent_at=is.null`, { reminder_sent_at: now() }); return Array.isArray(rows) && rows.length > 0; },
  };
}

function missingStore() {
  const no = async () => { throw Object.assign(new Error("Supabase is not configured"), { status: 503, code: "no_database", publicMessage: "De database van Pixelgroet is nog niet ingesteld. Probeer het later nog eens." }); };
  return { kind: "missing", createInvite: no, getInvite: no, updateInvite: no, addRsvp: no, listRsvps: no, createPayment: no, getPayment: no, updatePayment: no, claimPaid: no, listPayments: no,
    addGuest: no, getGuest: no, listGuests: no, updateGuest: no, upcomingInvites: no, claimReminder: no };
}

let instance = null;
export function store() {
  if (instance) return instance;
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, DATA_FILE } = process.env;
  instance = SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
    ? supabaseStore(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
    // on Vercel a local file cannot be kept (each request may run elsewhere), so without Supabase say so clearly
    : process.env.VERCEL && !DATA_FILE ? missingStore()
    : localStore(DATA_FILE || path.join(process.cwd(), ".data", "db.json"));
  return instance;
}
/** Tests use this to start from an empty store. */
export function resetStore() { instance = null; }
