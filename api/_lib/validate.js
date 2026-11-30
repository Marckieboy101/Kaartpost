const FIELDS = ["e", "h", "a", "m", "d", "u", "v", "l", "p", "c", "k", "w", "r", "n", "f", "s"];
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
  return out;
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
