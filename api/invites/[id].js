import { handle, readBody, send } from "../_lib/http.js";
import { loadInvite, publicInvite } from "../_lib/invites.js";
import { store } from "../_lib/store.js";
import { cleanInvite, cleanTheme } from "../_lib/validate.js";

export default handle({
  /** GET /api/invites/:id — what a guest needs to see the invitation. */
  async GET(req, res) {
    const row = await loadInvite(req, res);
    if (row) send(res, 200, { invite: publicInvite(row) });
  },
  /** PUT /api/invites/:id  {theme, data}  (owner) — save changes. The plan can only change through a payment. */
  async PUT(req, res) {
    const row = await loadInvite(req, res, { owner: true });
    if (!row) return;
    const body = await readBody(req);
    const updated = await store().updateInvite(row.id, { theme: cleanTheme(body.theme), data: cleanInvite(body.data) });
    send(res, 200, { invite: publicInvite(updated) });
  },
});
