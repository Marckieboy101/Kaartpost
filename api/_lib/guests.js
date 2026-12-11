/**
 * Guests that Pixelgroet emailed. Each gets a personal link with a code (?g=...), so the maker can see who opened the
 * invitation and who still has to reply. Older databases without the guests table keep working: then the
 * links simply have no code and the overview stays empty.
 */
import { newId } from "./http.js";
import { store } from "./store.js";

export const guestCode = (v) => (/^[0-9A-Za-z]{12}$/.test(String(v || "")) ? String(v) : "");

export function guestLink(base, inviteId, { name = "", code = "" } = {}) {
  const q = new URLSearchParams();
  if (name) q.set("voor", name);
  if (code) q.set("g", code);
  const s = q.toString().replace(/\+/g, "%20");
  return `${base}/u/${inviteId}${s ? "?" + s : ""}`;
}

/** Finds or adds a guest row per email address. Returns a Map email -> guest (empty if the table is missing). */
export async function ensureGuests(inviteId, list) {
  const out = new Map();
  try {
    const known = new Map((await store().listGuests(inviteId)).map((g) => [g.email, g]));
    for (const { name, email } of list) {
      let g = known.get(email);
      if (!g) g = await store().addGuest({ id: newId(12), invite_id: inviteId, name, email });
      else if (name && name !== g.name) g = (await store().updateGuest(g.id, { name })) || g;
      out.set(email, g);
    }
  } catch (e) { console.error("guests", e.message); }
  return out;
}

export async function listGuestsSafe(inviteId) {
  try { return (await store().listGuests(inviteId)) || []; } catch (e) { console.error("guests", e.message); return []; }
}

/** The first time a guest opens their own link. */
export async function markOpened(invite, code) {
  if (!code) return;
  try {
    const g = await store().getGuest(code);
    if (g && g.invite_id === invite.id && !g.opened_at) await store().updateGuest(g.id, { opened_at: new Date().toISOString() });
  } catch (e) { console.error("guest open", e.message); }
}

/**
 * Ties a reply to the guest who sent it: by the code in their link, or else by exactly the same name
 * (for a personal link shared some other way). A guest who replies has obviously opened it too.
 */
export async function linkReply(invite, code, rsvp) {
  try {
    let g = code ? await store().getGuest(code) : null;
    if (g && g.invite_id !== invite.id) g = null;
    if (!g) {
      const name = rsvp.name.trim().toLowerCase();
      g = (await store().listGuests(invite.id)).find((x) => !x.rsvp_id && x.name && x.name.trim().toLowerCase() === name) || null;
    }
    if (!g) return null;
    const at = new Date().toISOString();
    return await store().updateGuest(g.id, { rsvp_id: rsvp.id, coming: rsvp.coming, replied_at: at, opened_at: g.opened_at || at });
  } catch (e) { console.error("guest reply", e.message); return null; }
}

/** "replied" | "opened" | "sent" */
export const statusOf = (g) => (g.rsvp_id ? "replied" : g.opened_at ? "opened" : "sent");

/** Hours a maker has to wait before reminding the same guest again. */
export const REMIND_PAUSE_HOURS = 20;
export const recentlyReminded = (g, now = Date.now()) => Boolean(g.reminded_at) && now - Date.parse(g.reminded_at) < REMIND_PAUSE_HOURS * 3600e3;
