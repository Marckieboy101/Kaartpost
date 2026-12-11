import { baseUrl, clientIp, fail, handle, newId, rateLimited, readBody, send } from "../../_lib/http.js";
import { guestCode, linkReply } from "../../_lib/guests.js";
import { loadInvite } from "../../_lib/invites.js";
import { trySend } from "../../_lib/mail.js";
import { rsvpNoticeMail } from "../../_lib/mails.js";
import { isPaid, planOf } from "../../_lib/plans.js";
import { store } from "../../_lib/store.js";
import { cleanRsvp } from "../../_lib/validate.js";

const MAX_REPLIES = 2000;

/** POST /api/invites/:id/rsvp  {name, coming, count, note} — a guest's reply. No account needed. The maker gets an email when they left an address. */
export default handle({
  async POST(req, res) {
    const row = await loadInvite(req, res);
    if (!row) return;
    if (rateLimited(`rsvp:${row.id}:${clientIp(req)}`, 10, 10 * 60 * 1000)) return fail(res, 429, "rate_limited", "Je hebt al een paar keer gereageerd. Probeer het later nog eens.");
    const body = await readBody(req, 4000);
    const reply = cleanRsvp(body);
    const existing = await store().listRsvps(row.id);
    if (!isPaid(row.plan)) return fail(res, 402, "not_active", "Dit is nog een voorbeeld. Reageren kan zodra de afzender de uitnodiging echt verstuurt.");
    // one card is one guest: when every card has answered, the list is full
    if (existing.length >= Math.min(MAX_REPLIES, planOf(row.plan).guests)) return fail(res, 409, "full", "Er kunnen geen antwoorden meer bij. Laat het de afzender even persoonlijk weten.");
    const rsvpId = newId(12);
    await store().addRsvp({ id: rsvpId, invite_id: row.id, ...reply });
    await linkReply(row, guestCode(body.g), { id: rsvpId, ...reply });
    if (row.owner_email) {
      const all = [...existing, reply];
      const totals = { coming: all.filter((r) => r.coming).length, notComing: all.filter((r) => !r.coming).length, people: all.reduce((n, r) => n + (r.coming ? r.count : 0), 0) };
      await trySend({ ...rsvpNoticeMail({ invite: row, reply, totals, dashLink: `${baseUrl(req)}/beheer/${row.id}` }), to: row.owner_email });
    }
    send(res, 201, { ok: true });
  },
});
