import { baseUrl, bearer, handle, readBody, send } from "../_lib/http.js";
import { guestCode, markOpened } from "../_lib/guests.js";
import { loadInvite, publicInvite } from "../_lib/invites.js";
import { trySend } from "../_lib/mail.js";
import { ownerLinkMail } from "../_lib/mails.js";
import { store } from "../_lib/store.js";
import { cleanInvite, cleanOwnerEmail, cleanRemindDays, cleanTheme } from "../_lib/validate.js";

export default handle({
  /**
   * GET /api/invites/:id — what a guest needs to see the invitation.
   * Before anything is paid guests can still look, but the page shows it as a preview with a watermark and replying is off.
   */
  async GET(req, res) {
    const row = await loadInvite(req, res);
    if (!row) return;
    // ?g= is the guest's personal code from their email: the first visit counts as "opened" for the maker's overview
    if (!bearer(req)) await markOpened(row, guestCode(req.query?.g));
    send(res, 200, { invite: publicInvite(row) });
  },
  /**
   * PUT /api/invites/:id  {theme, data, ownerEmail?}  (owner) — save changes. The plan can only change through a payment.
   * A new or changed email address gets the owner link by email.
   */
  async PUT(req, res) {
    const row = await loadInvite(req, res, { owner: true });
    if (!row) return;
    const body = await readBody(req);
    const patch = { theme: cleanTheme(body.theme), data: cleanInvite(body.data) };
    if (body.ownerEmail !== undefined) patch.owner_email = cleanOwnerEmail(body.ownerEmail);
    if (body.remindDays !== undefined) patch.remind_days = cleanRemindDays(body.remindDays);
    const updated = await store().updateInvite(row.id, patch);
    let mailed = false;
    if (patch.owner_email && patch.owner_email !== (row.owner_email || "")) {
      const base = baseUrl(req);
      mailed = await trySend({ ...ownerLinkMail({ invite: updated, ownerLink: `${base}/beheer/${row.id}#sleutel=${bearer(req)}`, guestLink: `${base}/u/${row.id}` }), to: patch.owner_email });
    }
    send(res, 200, { invite: publicInvite(updated), ownerEmail: updated.owner_email || "", remindDays: updated.remind_days ?? 3, mailed });
  },
});
