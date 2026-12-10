import { handle, send } from "../../_lib/http.js";
import { listGuestsSafe, recentlyReminded, statusOf } from "../../_lib/guests.js";
import { loadInvite, publicInvite } from "../../_lib/invites.js";
import { planOf } from "../../_lib/plans.js";
import { store } from "../../_lib/store.js";

/**
 * GET /api/invites/:id/rsvps (owner) — the reply list with totals, plus the guests Pixelgroet emailed
 * (who opened the invitation, who replied) and the automatic reminder setting.
 * Shows the first `listLimit` replies (every plan now shows all); totals always count everyone.
 */
export default handle({
  async GET(req, res) {
    const row = await loadInvite(req, res, { owner: true });
    if (!row) return;
    const all = await store().listRsvps(row.id);
    const plan = planOf(row.plan);
    const visible = all.slice(0, plan.listLimit).map(({ id, name, coming, count, note, created_at }) => ({ id, name, coming, count, note, created_at }));
    const totals = {
      replies: all.length,
      coming: all.filter((r) => r.coming).length,
      notComing: all.filter((r) => !r.coming).length,
      people: all.reduce((n, r) => n + (r.coming ? r.count : 0), 0),
    };
    const guests = (await listGuestsSafe(row.id)).map((g) => ({
      id: g.id, name: g.name, email: g.email, status: statusOf(g), coming: g.coming,
      openedAt: g.opened_at, repliedAt: g.replied_at, remindedAt: g.reminded_at, reminders: g.reminders || 0, canRemind: !g.rsvp_id && !recentlyReminded(g),
    }));
    send(res, 200, {
      invite: publicInvite(row), ownerEmail: row.owner_email || "", emailsSent: row.emails_sent || 0, rsvps: visible, hidden: all.length - visible.length, totals,
      guests, remindDays: row.remind_days ?? 3, reminderSentAt: row.reminder_sent_at || null,
    });
  },
});
