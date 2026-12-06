import { baseUrl, fail, handle, rateLimited, readBody, send } from "../../_lib/http.js";
import { loadInvite } from "../../_lib/invites.js";
import { mailMode, sendMails, validEmail } from "../../_lib/mail.js";
import { invitationMail } from "../../_lib/mails.js";
import { planOf } from "../../_lib/plans.js";
import { store } from "../../_lib/store.js";

const PER_CALL = 50;

/**
 * POST /api/invites/:id/send  {guests: [{name, email}]}  (owner) — emails each guest their personal link.
 * The plan caps how many invitations one invitation may email in total; replies go to the maker's address.
 */
export default handle({
  async POST(req, res) {
    const row = await loadInvite(req, res, { owner: true });
    if (!row) return;
    if (mailMode() === "off") return fail(res, 503, "mail_off", "Mailen vanaf Kaartpost staat nog uit. Gebruik de knoppen voor Gmail of Outlook.");
    if (rateLimited(`send:${row.id}`, 6, 10 * 60 * 1000)) return fail(res, 429, "rate_limited", "Je hebt net veel mails verstuurd. Probeer het over tien minuten opnieuw.");
    const body = await readBody(req, 40000);
    const seen = new Set();
    const guests = (Array.isArray(body.guests) ? body.guests : [])
      .map((g) => ({ name: String(g?.name ?? "").trim().slice(0, 80), email: String(g?.email ?? "").trim().toLowerCase() }))
      .filter((g) => validEmail(g.email) && !seen.has(g.email) && seen.add(g.email));
    if (!guests.length) return fail(res, 400, "no_guests", "Vul bij minstens één gast een geldig e-mailadres in.");
    if (guests.length > PER_CALL) return fail(res, 400, "too_many", `Verstuur maximaal ${PER_CALL} mails tegelijk.`);
    const plan = planOf(row.plan), used = row.emails_sent || 0, left = plan.guests - used;
    if (guests.length > left) return fail(res, 402, "plan_limit", !used && !plan.guests
      ? "Kies eerst losse kaarten of een pakket, dan kun je de uitnodiging versturen."
      : left > 0
        ? `Je kunt nog ${left} ${left === 1 ? "mail" : "mails"} versturen. Koop extra kaarten of kies een pakket voor meer gasten.`
        : `Je hebt al ${plan.guests} ${plan.guests === 1 ? "mail" : "mails"} verstuurd, evenveel als je kaarten. Koop extra kaarten of kies een pakket voor meer gasten.`);
    const base = baseUrl(req);
    const results = await sendMails(guests.map((g) => ({
      ...invitationMail({ invite: row, guestName: g.name, link: `${base}/u/${row.id}${g.name ? "?voor=" + encodeURIComponent(g.name) : ""}`, replyTo: row.owner_email || undefined }),
      to: g.email,
    })));
    const sent = results.filter((r) => r.ok).length;
    if (sent) await store().updateInvite(row.id, { emails_sent: used + sent });
    send(res, 200, { results: results.map(({ to, ok }) => ({ email: to, ok })), sent, remaining: plan.guests - used - sent });
  },
});
