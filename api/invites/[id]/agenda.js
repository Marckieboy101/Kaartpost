import { baseUrl, fail, handle } from "../../_lib/http.js";
import { icsFor } from "../../_lib/calendar.js";
import { loadInvite } from "../../_lib/invites.js";

/** GET /api/invites/:id/agenda — the invitation as a calendar file (.ics), for "add to calendar". Public, like the invitation itself. */
export default handle({
  async GET(req, res) {
    const row = await loadInvite(req, res);
    if (!row) return;
    const ics = icsFor(row, `${baseUrl(req)}/u/${row.id}`);
    if (!ics) return fail(res, 404, "no_date", "Deze uitnodiging heeft geen datum.");
    const name = String(row.data?.h || "uitnodiging").normalize("NFD").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "uitnodiging";
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/calendar; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${name}.ics"`);
    res.setHeader("Cache-Control", "no-store");
    res.end(ics);
  },
});
