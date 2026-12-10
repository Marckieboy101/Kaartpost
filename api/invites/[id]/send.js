import { baseUrl, fail, handle, rateLimited, readBody, send } from "../../_lib/http.js";
import { ensureGuests, guestLink } from "../../_lib/guests.js";
import { loadInvite } from "../../_lib/invites.js";
import { mailMode, sendMails, validEmail } from "../../_lib/mail.js";
import { invitationMail } from "../../_lib/mails.js";
import { planOf } from "../../_lib/plans.js";
import { store } from "../../_lib/store.js";

const PER_CALL = 50;
const PER_CALL_WITH_PDF = 10;
const MAX_PREVIEW = 400 * 1024, MAX_PDF = 2 * 1024 * 1024;

/** A base64 file from the browser (a data: URL is fine too), checked by its first bytes. */
function fileFrom(value, magic, max, label) {
  if (value == null || value === "") return null;
  const raw = String(value).replace(/^data:[^,]*,/, "");
  const buf = Buffer.from(raw, "base64");
  if (!buf.length || buf.length > max || !buf.subarray(0, magic.length).equals(magic))
    throw Object.assign(new Error(`bad_${label}`), { status: 400, code: `bad_${label}`, publicMessage: label === "pdf" ? "De pdf kon niet worden meegestuurd. Probeer het opnieuw of verstuur zonder pdf." : "Het voorbeeld van de kaart kon niet worden meegestuurd." });
  return buf;
}
const slug = (s) => String(s || "uitnodiging").toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "uitnodiging";

/**
 * POST /api/invites/:id/send  {guests: [{name, email}]}  (owner) — emails each guest their personal link.
 * The plan caps how many invitations one invitation may email in total; replies go to the maker's address.
 * Optional: preview (JPEG, base64) is shown in the mail as a picture of the card; pdf (base64) is attached.
 */
export default handle({
  async POST(req, res) {
    const row = await loadInvite(req, res, { owner: true });
    if (!row) return;
    if (mailMode() === "off") return fail(res, 503, "mail_off", "Mailen vanaf Pixelgroet staat nog uit. Gebruik de knoppen voor Gmail of Outlook.");
    if (rateLimited(`send:${row.id}`, 20, 10 * 60 * 1000)) return fail(res, 429, "rate_limited", "Je hebt net veel mails verstuurd. Probeer het over tien minuten opnieuw.");
    const body = await readBody(req, 4_000_000);
    const preview = fileFrom(body.preview, Buffer.from([0xff, 0xd8, 0xff]), MAX_PREVIEW, "preview");
    const pdf = fileFrom(body.pdf, Buffer.from("%PDF-"), MAX_PDF, "pdf");
    const seen = new Set();
    const guests = (Array.isArray(body.guests) ? body.guests : [])
      .map((g) => ({ name: String(g?.name ?? "").trim().slice(0, 80), email: String(g?.email ?? "").trim().toLowerCase() }))
      .filter((g) => validEmail(g.email) && !seen.has(g.email) && seen.add(g.email));
    if (!guests.length) return fail(res, 400, "no_guests", "Vul bij minstens één gast een geldig e-mailadres in.");
    const perCall = pdf ? PER_CALL_WITH_PDF : PER_CALL;
    if (guests.length > perCall) return fail(res, 400, "too_many", `Verstuur maximaal ${perCall} mails tegelijk${pdf ? " met een pdf erbij" : ""}.`);
    const plan = planOf(row.plan), used = row.emails_sent || 0, left = plan.guests - used;
    if (guests.length > left) return fail(res, 402, "plan_limit", !used && !plan.guests
      ? "Kies eerst losse kaarten of een pakket, dan kun je de uitnodiging versturen."
      : left > 0
        ? `Je kunt nog ${left} ${left === 1 ? "mail" : "mails"} versturen. Koop extra kaarten of kies een pakket voor meer gasten.`
        : `Je hebt al ${plan.guests} ${plan.guests === 1 ? "mail" : "mails"} verstuurd, evenveel als je kaarten. Koop extra kaarten of kies een pakket voor meer gasten.`);
    const base = baseUrl(req), name = slug(row.data?.h);
    const inline = preview ? [{ cid: `kaart-${row.id}@pixelgroet`, filename: `${name}.jpg`, type: "image/jpeg", data: preview }] : [];
    const attachments = pdf ? [{ filename: `${name}.pdf`, type: "application/pdf", data: pdf }] : [];
    // each guest gets a personal link with their own code, so the maker can see who opened it and who still has to reply
    const known = await ensureGuests(row.id, guests);
    const results = await sendMails(guests.map((g) => ({
      ...invitationMail({ invite: row, guestName: g.name, link: guestLink(base, row.id, { name: g.name, code: known.get(g.email)?.id }), replyTo: row.owner_email || undefined, previewCid: inline[0]?.cid, withPdf: !!pdf }),
      inline, attachments,
      to: g.email,
    })));
    const sent = results.filter((r) => r.ok).length;
    if (sent) await store().updateInvite(row.id, { emails_sent: used + sent });
    send(res, 200, { results: results.map(({ to, ok }) => ({ email: to, ok })), sent, remaining: plan.guests - used - sent });
  },
});
