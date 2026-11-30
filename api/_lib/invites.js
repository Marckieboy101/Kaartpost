import { bearer, fail, tokenMatches } from "./http.js";
import { store } from "./store.js";

export const publicInvite = (row) => ({ id: row.id, theme: row.theme, data: row.data, plan: row.plan || "" });

export const routeId = (req) => {
  const id = String(req.query?.id || "");
  return /^[0-9A-Za-z]{6,20}$/.test(id) ? id : "";
};

/** Loads the invitation from the route, or answers 404. With owner=true also checks the edit token. */
export async function loadInvite(req, res, { owner = false } = {}) {
  const id = routeId(req);
  const row = id ? await store().getInvite(id) : null;
  if (!row) { fail(res, 404, "not_found", "Deze uitnodiging bestaat niet (meer)."); return null; }
  if (owner && !tokenMatches(bearer(req), row.token_hash)) { fail(res, 403, "forbidden", "Deze beheerlink klopt niet."); return null; }
  return row;
}
