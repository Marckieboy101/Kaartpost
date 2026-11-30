import { clientIp, fail, handle, newId, rateLimited, readBody, send } from "../../_lib/http.js";
import { loadInvite } from "../../_lib/invites.js";
import { store } from "../../_lib/store.js";
import { cleanRsvp } from "../../_lib/validate.js";

const MAX_REPLIES = 2000;

/** POST /api/invites/:id/rsvp  {name, coming, count, note} — a guest's reply. No account needed. */
export default handle({
  async POST(req, res) {
    const row = await loadInvite(req, res);
    if (!row) return;
    if (rateLimited(`rsvp:${row.id}:${clientIp(req)}`, 10, 10 * 60 * 1000)) return fail(res, 429, "rate_limited", "Je hebt al een paar keer gereageerd. Probeer het later nog eens.");
    const reply = cleanRsvp(await readBody(req, 4000));
    const existing = await store().listRsvps(row.id);
    if (existing.length >= MAX_REPLIES) return fail(res, 409, "full", "Deze uitnodiging neemt geen antwoorden meer aan.");
    await store().addRsvp({ id: newId(12), invite_id: row.id, ...reply });
    send(res, 201, { ok: true });
  },
});
