import { baseUrl, fail, handle, rateLimited, readBody, send } from "../../_lib/http.js";
import { googleCalendarLink } from "../../_lib/calendar.js";
import { guestLink, listGuestsSafe, recentlyReminded, statusOf } from "../../_lib/guests.js";
import { loadInvite } from "../../_lib/invites.js";
import { mailMode, sendMails } from "../../_lib/mail.js";
import { reminderMail } from "../../_lib/mails.js";
import { isPaid } from "../../_lib/plans.js";
import { store } from "../../_lib/store.js";

const PER_CALL = 100;

/**
 * POST /api/invites/:id/remind  {group: "opened" | "unopened" | "all"}  (owner)
 * Emails a reminder to the guests who have not replied yet: those who opened the invitation ("opened"),
 * those who did not open it yet ("unopened"), or both ("all"). A guest gets at most one reminder per 20 hours.
 * Reminders are free: they go to guests who already got a card.
 */
export default handle({
  async POST(req, res) {
    const row = await loadInvite(req, res, { owner: true });
    if (!row) return;
    if (mailMode() === "off") return fail(res, 503, "mail_off", "Mailen vanaf Pixelgroet staat nog uit.");
    if (!isPaid(row.plan)) return fail(res, 402, "not_active", "Kies eerst losse kaarten of een pakket, dan kun je herinneringen sturen.");
    if (rateLimited(`remind:${row.id}`, 10, 10 * 60 * 1000)) return fail(res, 429, "rate_limited", "Je hebt net veel herinneringen verstuurd. Probeer het over tien minuten opnieuw.");
    const { group = "opened" } = await readBody(req, 2000);
    if (!["opened", "unopened", "all"].includes(group)) return fail(res, 400, "invalid", "Het verzoek klopt niet.");
    const want = (g) => group === "all" ? statusOf(g) !== "replied" : group === "opened" ? statusOf(g) === "opened" : statusOf(g) === "sent";
    const targets = (await listGuestsSafe(row.id)).filter((g) => want(g) && !recentlyReminded(g));
    if (!targets.length) return send(res, 200, { sent: 0, results: [], left: 0 });
    const batch = targets.slice(0, PER_CALL), base = baseUrl(req);
    const results = await sendMails(batch.map((g) => {
      const link = guestLink(base, row.id, { name: g.name, code: g.id });
      return { ...reminderMail({ invite: row, guestName: g.name, link, kind: "nudge", icsLink: row.data?.d ? `${base}/api/invites/${row.id}/agenda` : "", googleLink: googleCalendarLink(row, link), replyTo: row.owner_email || undefined }), to: g.email };
    }));
    const at = new Date().toISOString();
    for (const [i, r] of results.entries()) if (r.ok) await store().updateGuest(batch[i].id, { reminded_at: at, reminders: (batch[i].reminders || 0) + 1 });
    const sent = results.filter((r) => r.ok).length;
    send(res, 200, { sent, results: results.map(({ to, ok }) => ({ email: to, ok })), left: targets.length - batch.length });
  },
});
