import { clientIp, fail, handle, hashToken, newId, newToken, rateLimited, readBody, send } from "../_lib/http.js";
import { publicInvite } from "../_lib/invites.js";
import { store } from "../_lib/store.js";
import { cleanInvite, cleanTheme } from "../_lib/validate.js";

/** POST /api/invites  {theme, data}  ->  {invite, editToken}. The edit token is shown once and only its hash is stored. */
export default handle({
  async POST(req, res) {
    if (rateLimited("create:" + clientIp(req), 30, 60 * 60 * 1000)) return fail(res, 429, "rate_limited", "Je hebt net veel uitnodigingen gemaakt. Probeer het over een uur opnieuw.");
    const body = await readBody(req);
    const theme = cleanTheme(body.theme), data = cleanInvite(body.data);
    const token = newToken();
    const row = await store().createInvite({ id: newId(), token_hash: hashToken(token), theme, data, plan: "" });
    send(res, 201, { invite: publicInvite(row), editToken: token });
  },
});
