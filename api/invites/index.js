import { baseUrl, clientIp, fail, handle, hashToken, newId, newToken, rateLimited, readBody, send } from "../_lib/http.js";
import { publicInvite } from "../_lib/invites.js";
import { trySend } from "../_lib/mail.js";
import { ownerLinkMail } from "../_lib/mails.js";
import { store } from "../_lib/store.js";
import { cleanInvite, cleanOwnerEmail, cleanTheme } from "../_lib/validate.js";

/**
 * POST /api/invites  {theme, data, ownerEmail?}  ->  {invite, editToken, mailed}.
 * The edit token is shown once and only its hash is stored. With an email address (and mail switched on)
 * the maker also gets the owner link by email, so it cannot get lost.
 */
export default handle({
  async POST(req, res) {
    if (rateLimited("create:" + clientIp(req), 30, 60 * 60 * 1000)) return fail(res, 429, "rate_limited", "Je hebt net veel uitnodigingen gemaakt. Probeer het over een uur opnieuw.");
    const body = await readBody(req);
    const theme = cleanTheme(body.theme), data = cleanInvite(body.data), ownerEmail = cleanOwnerEmail(body.ownerEmail);
    const token = newToken();
    const row = await store().createInvite({ id: newId(), token_hash: hashToken(token), theme, data, plan: "", owner_email: ownerEmail, emails_sent: 0 });
    const base = baseUrl(req);
    const mailed = ownerEmail
      ? await trySend({ ...ownerLinkMail({ invite: row, ownerLink: `${base}/beheer/${row.id}#sleutel=${token}`, guestLink: `${base}/u/${row.id}` }), to: ownerEmail })
      : false;
    send(res, 201, { invite: publicInvite(row), editToken: token, ownerEmail, mailed });
  },
});
