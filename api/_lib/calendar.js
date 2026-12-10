/**
 * "Add to calendar" for an invitation: an .ics file (Apple Calendar, Outlook, most phones) and a Google Calendar link.
 * Times are Dutch time (Europe/Amsterdam). Without a start time (data.u) it is an all-day event.
 * Without an end time the event lasts three hours.
 */
const HOURS = 3;
const pad = (n) => String(n).padStart(2, "0");

/** {start, end, allDay} as calendar strings, or null when the invitation has no valid date. */
export function eventTimes(data = {}) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(data.d || ""));
  if (!m) return null;
  const [y, mo, d] = m.slice(1).map(Number);
  const t = /^(\d{1,2})[:.](\d{2})/.exec(String(data.u || "").trim());
  if (!t || +t[1] > 23 || +t[2] > 59) {
    const next = new Date(Date.UTC(y, mo - 1, d + 1));
    return { allDay: true, start: `${y}${pad(mo)}${pad(d)}`, end: `${next.getUTCFullYear()}${pad(next.getUTCMonth() + 1)}${pad(next.getUTCDate())}` };
  }
  // wall-clock arithmetic in UTC, so the date rolls over correctly past midnight
  const s = new Date(Date.UTC(y, mo - 1, d, +t[1], +t[2])), e = new Date(s.getTime() + HOURS * 3600e3);
  const f = (x) => `${x.getUTCFullYear()}${pad(x.getUTCMonth() + 1)}${pad(x.getUTCDate())}T${pad(x.getUTCHours())}${pad(x.getUTCMinutes())}00`;
  return { allDay: false, start: f(s), end: f(e) };
}

const icsText = (s) => String(s ?? "").replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
/** Lines may be at most 75 bytes; longer ones continue on the next line after a space (never splitting a character). */
function fold(line) {
  const out = []; let cur = "", bytes = 0;
  for (const ch of line) {
    const b = Buffer.byteLength(ch);
    if (bytes + b > (out.length ? 74 : 75)) { out.push(cur); cur = ""; bytes = 0; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join("\r\n ");
}

const TZ = [
  "BEGIN:VTIMEZONE", "TZID:Europe/Amsterdam",
  "BEGIN:DAYLIGHT", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0200", "TZNAME:CEST", "DTSTART:19700329T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "END:DAYLIGHT",
  "BEGIN:STANDARD", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0100", "TZNAME:CET", "DTSTART:19701025T030000", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "END:STANDARD",
  "END:VTIMEZONE",
];

const titleOf = (invite) => String(invite.data?.h || (invite.data?.lg === "en" ? "Invitation" : "Uitnodiging"));
const placeOf = (data) => [data.v, data.l].filter(Boolean).join(", ");

/** The .ics file for an invitation, or null without a date. link = the guest's page. */
export function icsFor(invite, link) {
  const data = invite.data || {}, t = eventTimes(data);
  if (!t) return null;
  const en = data.lg === "en";
  const desc = [data.m, link ? `${en ? "Your invitation" : "Je uitnodiging"}: ${link}` : ""].filter(Boolean).join("\n\n");
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Pixelgroet//Uitnodiging//NL", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    ...(t.allDay ? [] : TZ),
    "BEGIN:VEVENT",
    `UID:${invite.id}@pixelgroet`,
    `DTSTAMP:${stamp}`,
    t.allDay ? `DTSTART;VALUE=DATE:${t.start}` : `DTSTART;TZID=Europe/Amsterdam:${t.start}`,
    t.allDay ? `DTEND;VALUE=DATE:${t.end}` : `DTEND;TZID=Europe/Amsterdam:${t.end}`,
    `SUMMARY:${icsText(titleOf(invite))}`,
    ...(placeOf(data) ? [`LOCATION:${icsText(placeOf(data))}`] : []),
    ...(desc ? [`DESCRIPTION:${icsText(desc)}`] : []),
    ...(link ? [`URL:${link}`] : []),
    "END:VEVENT", "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}

/** A link that opens Google Calendar with the event filled in, or "" without a date. */
export function googleCalendarLink(invite, link) {
  const data = invite.data || {}, t = eventTimes(data);
  if (!t) return "";
  const p = new URLSearchParams({ action: "TEMPLATE", text: titleOf(invite), dates: `${t.start}/${t.end}` });
  if (!t.allDay) p.set("ctz", "Europe/Amsterdam");
  if (placeOf(data)) p.set("location", placeOf(data));
  if (link) p.set("details", link);
  return "https://calendar.google.com/calendar/render?" + p.toString();
}

/** Today's date in the Netherlands, as YYYY-MM-DD. */
export const todayNL = (at = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam", year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
/** Whole days from one YYYY-MM-DD to another. */
export const daysBetween = (from, to) => Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 864e5);
export const addDays = (iso, n) => new Date(Date.parse(iso + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
