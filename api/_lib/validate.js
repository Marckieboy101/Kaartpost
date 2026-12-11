const FIELDS = ["e", "h", "a", "m", "d", "u", "v", "l", "p", "c", "k", "w", "r", "n", "f", "s", "lg"];
const bad = (msg) => Object.assign(new Error("invalid"), { status: 400, detail: msg });

export function cleanTheme(theme) {
  const t = String(theme || "");
  if (!/^[a-z0-9-]{1,40}$/.test(t)) throw bad("theme");
  return t;
}

/** Keeps only known invitation fields, as strings of bounded length. */
export function cleanInvite(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) throw bad("data");
  const out = {};
  for (const k of FIELDS) {
    if (data[k] === undefined || data[k] === null) continue;
    const v = String(data[k]);
    if (v.length > 4000) throw bad(k);
    out[k] = v;
  }
  if (!out.h) throw bad("h");
  // the invitation's language: Dutch or English (an unknown value is dropped, and Dutch is assumed)
  if (out.lg !== undefined && out.lg !== "nl" && out.lg !== "en") delete out.lg;
  return out;
}

/** Optional email address of the maker: "" clears it, anything else must look like an address. */
export function cleanOwnerEmail(v) {
  const s = String(v ?? "").trim().toLowerCase();
  if (s && (s.length > 200 || !/^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/.test(s))) throw bad("ownerEmail");
  return s;
}

export function cleanRsvp(body) {
  const name = String(body?.name ?? "").trim();
  if (name.length < 1 || name.length > 100) throw bad("name");
  const coming = body?.coming === true || body?.coming === "ja" || body?.coming === "true";
  let count = parseInt(body?.count ?? 1, 10);
  if (!Number.isFinite(count) || count < 1) count = 1;
  if (count > 20) throw bad("count");
  const note = String(body?.note ?? "").trim().slice(0, 500);
  return { name, coming, count: coming ? count : 0, note };
}

/** Days before the date that guests get an automatic reminder: 0 (off), 1, 2, 3 or 7. */
export const REMIND_CHOICES = [0, 1, 2, 3, 7];
export function cleanRemindDays(v) {
  const n = Number(v);
  if (!REMIND_CHOICES.includes(n)) throw bad("remindDays");
  return n;
}
