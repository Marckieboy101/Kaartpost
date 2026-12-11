import { addDays, daysBetween, googleCalendarLink, todayNL } from "../_lib/calendar.js";
import { guestLink, listGuestsSafe } from "../_lib/guests.js";
import { fail, handle, send } from "../_lib/http.js";
import { mailMode, sendMails } from "../_lib/mail.js";
import { reminderMail } from "../_lib/mails.js";
import { isPaid } from "../_lib/plans.js";
import { store } from "../_lib/store.js";

const MAX_DAYS = 7;

/**
 * GET /api/cron/reminders — run once a day by Vercel Cron (see vercel.json).
 * For every paid invitation whose date is within its "remind_days" (default 3), each emailed guest who is coming
 * or has not replied yet gets one reminder with "add to calendar" links. Guests who said no get nothing.
 * Vercel sends "Authorization: Bearer <CRON_SECRET>"; without the right secret nothing happens.
 */
export async function runReminders({ base, today = todayNL() }) {
  const invites = await store().upcomingInvites(today, addDays(today, MAX_DAYS));
  const report = [];
  for (const inv of invites) {
    const days = daysBetween(today, inv.data?.d);
    if (!isPaid(inv.plan) || days < 0 || days > (inv.remind_days ?? 3)) continue;
    if (!(await store().claimReminder(inv.id))) continue;
    const guests = (await listGuestsSafe(inv.id)).filter((g) => g.coming !== false);
    if (!guests.length) { report.push({ id: inv.id, sent: 0 }); continue; }
    const results = await sendMails(guests.map((g) => {
      const link = guestLink(base, inv.id, { name: g.name, code: g.id });
      return { ...reminderMail({ invite: inv, guestName: g.name, link, kind: "event", coming: g.coming, daysLeft: days, icsLink: `${base}/api/invites/${inv.id}/agenda`, googleLink: googleCalendarLink(inv, link), replyTo: inv.owner_email || undefined }), to: g.email };
    })).catch((e) => { console.error("reminders", inv.id, e.message); return []; });
    const sent = results.filter((r) => r.ok).length;
    // nothing went out at all (for example Gmail was down): try again on the next run
    if (!sent) await store().updateInvite(inv.id, { reminder_sent_at: null });
    report.push({ id: inv.id, sent });
  }
  return report;
}

export default handle({
  async GET(req, res) {
    const secret = process.env.CRON_SECRET;
    if (!secret || req.headers.authorization !== `Bearer ${secret}`) return fail(res, 401, "unauthorized", "Niet toegestaan.");
    if (mailMode() === "off") return send(res, 200, { skipped: "mail_off" });
    const base = (process.env.PUBLIC_BASE_URL || `https://${req.headers.host}`).replace(/\/$/, "");
    send(res, 200, { invites: await runReminders({ base }) });
  },
});
