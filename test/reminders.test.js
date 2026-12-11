import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { createApp } from "../server.js";
import { resetStore, store } from "../api/_lib/store.js";
import { eventTimes, icsFor, googleCalendarLink, todayNL, addDays } from "../api/_lib/calendar.js";
import { runReminders } from "../api/cron/reminders.js";

process.env.DATA_FILE = ":memory:";
delete process.env.SUPABASE_URL;
let server, base, smtp, inbox = [];

function fakeSmtp() {
  return net.createServer((sock) => {
    let data = false, buf = "", msg = null;
    sock.write("220 fake ESMTP\r\n");
    sock.on("data", (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf("\r\n")) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (data) { if (line === ".") { data = false; inbox.push(msg); sock.write("250 queued\r\n"); } else msg.raw += line.replace(/^\.\./, ".") + "\r\n"; continue; }
        const cmd = line.slice(0, 4).toUpperCase();
        if (cmd === "EHLO") sock.write("250-fake\r\n250 AUTH PLAIN\r\n");
        else if (cmd === "AUTH") sock.write("235 ok\r\n");
        else if (cmd === "MAIL") { msg = { to: "", raw: "" }; sock.write("250 ok\r\n"); }
        else if (cmd === "RCPT") { msg.to = line.match(/<(.*)>/)[1]; sock.write("250 ok\r\n"); }
        else if (cmd === "DATA") { data = true; sock.write("354 go\r\n"); }
        else if (cmd === "QUIT") { sock.write("221 bye\r\n"); sock.end(); }
        else sock.write("250 ok\r\n");
      }
    });
  });
}
const textOf = (m) => Buffer.from(m.raw.split("text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n")[1].split("--")[0].replace(/\s+/g, ""), "base64").toString();
const subjectOf = (m) => { const s = m.raw.match(/^Subject: (.*)$/m)[1]; const b = s.match(/^=\?UTF-8\?B\?(.*)\?=$/); return b ? Buffer.from(b[1], "base64").toString() : s; };

before(async () => {
  smtp = fakeSmtp().listen(0); await new Promise((r) => smtp.once("listening", r));
  server = createApp().listen(0); await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  Object.assign(process.env, { SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtp.address().port), SMTP_SECURE: "false", PUBLIC_BASE_URL: "https://pixelgroet.test", GMAIL_USER: "pixelgroet@gmail.test", GMAIL_APP_PASSWORD: "goed" });
});
after(() => { server.close(); smtp.close(); delete process.env.PUBLIC_BASE_URL; delete process.env.CRON_SECRET; });
beforeEach(() => { resetStore(); inbox = []; });

const api = (path, { method = "GET", body, token, headers = {} } = {}) =>
  fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined })
    .then(async (r) => ({ status: r.status, text: await r.clone().text(), json: await r.json().catch(() => null), headers: r.headers }));

async function paidInviteWithGuests(data = {}) {
  const c = await api("/api/invites", { method: "POST", body: { theme: "salie", data: { h: "Lotte wordt 30", f: "Lotte", d: "2027-06-12", u: "20:00", v: "Hotel Arena", l: "Amsterdam", ...data }, ownerEmail: "lotte@voorbeeld.nl" } });
  const { id } = c.json.invite, token = c.json.editToken;
  await store().updateInvite(id, { plan: "kaart:10" });
  await api(`/api/invites/${id}/send`, { method: "POST", token, body: { guests: [{ name: "Ria", email: "ria@voorbeeld.nl" }, { name: "Bas", email: "bas@voorbeeld.nl" }, { name: "Kim", email: "kim@voorbeeld.nl" }] } });
  const guests = await store().listGuests(id);
  const code = (name) => guests.find((g) => g.name === name).id;
  inbox = [];
  return { id, token, code };
}

test("each emailed guest gets a personal link; the owner sees who opened and who replied", async () => {
  const { id, token, code } = await paidInviteWithGuests();
  assert.equal((await store().listGuests(id)).length, 3);
  // Ria opens and replies, Bas only opens, Kim does nothing
  await api(`/api/invites/${id}?g=${code("Ria")}`);
  await api(`/api/invites/${id}/rsvp`, { method: "POST", body: { name: "Ria", coming: true, count: 2, g: code("Ria") } });
  await api(`/api/invites/${id}?g=${code("Bas")}`);
  // the owner looking at their own invitation does not count as a guest opening it
  await api(`/api/invites/${id}?g=${code("Kim")}`, { token });
  const r = await api(`/api/invites/${id}/rsvps`, { token });
  const by = Object.fromEntries(r.json.guests.map((g) => [g.name, g]));
  assert.equal(by.Ria.status, "replied"); assert.equal(by.Ria.coming, true);
  assert.equal(by.Bas.status, "opened");
  assert.equal(by.Kim.status, "sent");
  assert.equal(r.json.remindDays, 3);
});

test("a reply with the same name but without the code is still linked to the guest", async () => {
  const { id, token } = await paidInviteWithGuests();
  await api(`/api/invites/${id}/rsvp`, { method: "POST", body: { name: "kim ", coming: false } });
  const r = await api(`/api/invites/${id}/rsvps`, { token });
  assert.equal(r.json.guests.find((g) => g.name === "Kim").status, "replied");
});

test("one button reminds those who opened but did not reply, and not twice in a row", async () => {
  const { id, token, code } = await paidInviteWithGuests();
  await api(`/api/invites/${id}?g=${code("Bas")}`);
  await api(`/api/invites/${id}?g=${code("Ria")}`);
  await api(`/api/invites/${id}/rsvp`, { method: "POST", body: { name: "Ria", coming: true, g: code("Ria") } });
  assert.equal((await api(`/api/invites/${id}/remind`, { method: "POST", body: { group: "opened" } })).status, 403, "owner only");
  inbox = []; // (the maker got a note about Ria's reply)
  const r = await api(`/api/invites/${id}/remind`, { method: "POST", token, body: { group: "opened" } });
  assert.equal(r.status, 200);
  assert.equal(r.json.sent, 1);
  assert.deepEqual(inbox.map((m) => m.to), ["bas@voorbeeld.nl"]);
  assert.equal(subjectOf(inbox[0]), "Herinnering: Lotte wordt 30");
  const text = textOf(inbox[0]);
  assert.ok(text.includes(`https://pixelgroet.test/u/${id}?voor=Bas&g=${code("Bas")}`));
  assert.ok(text.includes(`https://pixelgroet.test/api/invites/${id}/agenda`));
  assert.match(inbox[0].raw, /Reply-To: <lotte@voorbeeld.nl>/);
  const again = await api(`/api/invites/${id}/remind`, { method: "POST", token, body: { group: "opened" } });
  assert.equal(again.json.sent, 0, "Bas was just reminded");
  const rest = await api(`/api/invites/${id}/remind`, { method: "POST", token, body: { group: "unopened" } });
  assert.deepEqual(rest.json.results.map((x) => x.email), ["kim@voorbeeld.nl"]);
  const list = await api(`/api/invites/${id}/rsvps`, { token });
  assert.equal(list.json.guests.find((g) => g.name === "Bas").reminders, 1);
  assert.equal(list.json.guests.find((g) => g.name === "Bas").canRemind, false);
});

test("reminders need a paid invitation", async () => {
  const c = await api("/api/invites", { method: "POST", body: { theme: "salie", data: { h: "X" } } });
  assert.equal((await api(`/api/invites/${c.json.invite.id}/remind`, { method: "POST", token: c.json.editToken, body: {} })).status, 402);
});

test("the automatic reminder goes out once, a few days before, and skips guests who said no", async () => {
  const today = todayNL(), date = addDays(today, 3);
  const { id, code } = await paidInviteWithGuests({ d: date });
  await api(`/api/invites/${id}/rsvp`, { method: "POST", body: { name: "Ria", coming: true, g: code("Ria") } });
  await api(`/api/invites/${id}/rsvp`, { method: "POST", body: { name: "Kim", coming: false, g: code("Kim") } });
  inbox = [];
  // four days before: not yet
  assert.deepEqual(await runReminders({ base: "https://pixelgroet.test", today: addDays(today, -1) }), []);
  const report = await runReminders({ base: "https://pixelgroet.test", today });
  assert.deepEqual(report, [{ id, sent: 2 }]);
  const ria = inbox.find((m) => m.to === "ria@voorbeeld.nl"), bas = inbox.find((m) => m.to === "bas@voorbeeld.nl");
  assert.equal(subjectOf(ria), "Over 3 dagen: Lotte wordt 30");
  assert.equal(subjectOf(bas), "Ben je erbij? Lotte wordt 30");
  assert.ok(textOf(ria).includes("calendar.google.com"));
  assert.equal(inbox.some((m) => m.to === "kim@voorbeeld.nl"), false);
  inbox = [];
  assert.deepEqual(await runReminders({ base: "https://pixelgroet.test", today }), [], "only once");
});

test("the owner can turn the automatic reminder off or change the days", async () => {
  const today = todayNL();
  const { id, token } = await paidInviteWithGuests({ d: addDays(today, 2) });
  const inv = await store().getInvite(id);
  const put = (remindDays) => api(`/api/invites/${id}`, { method: "PUT", token, body: { theme: inv.theme, data: inv.data, remindDays } });
  assert.equal((await put(5)).status, 400);
  assert.equal((await put(0)).json.remindDays, 0);
  assert.deepEqual(await runReminders({ base: "https://pixelgroet.test", today }), []);
  await put(1);
  assert.deepEqual(await runReminders({ base: "https://pixelgroet.test", today }), [], "2 days left, reminder at 1 day");
  assert.equal((await runReminders({ base: "https://pixelgroet.test", today: addDays(today, 1) }))[0].sent, 3);
});

test("the cron endpoint needs Vercel's secret", async () => {
  delete process.env.CRON_SECRET;
  assert.equal((await api("/api/cron/reminders")).status, 401);
  process.env.CRON_SECRET = "geheim";
  assert.equal((await api("/api/cron/reminders", { headers: { Authorization: "Bearer fout" } })).status, 401);
  const ok = await api("/api/cron/reminders", { headers: { Authorization: "Bearer geheim" } });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.json.invites, []);
});

test("add to calendar: an .ics file in Dutch time and a Google Calendar link", async () => {
  const { id } = await paidInviteWithGuests({ m: "Bubbels, muziek; en taart" });
  const r = await api(`/api/invites/${id}/agenda`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /text\/calendar/);
  assert.match(r.text, /DTSTART;TZID=Europe\/Amsterdam:20270612T200000/);
  assert.match(r.text, /DTEND;TZID=Europe\/Amsterdam:20270612T230000/);
  assert.match(r.text, /SUMMARY:Lotte wordt 30/);
  assert.match(r.text, /LOCATION:Hotel Arena\\, Amsterdam/);
  assert.ok(r.text.split("\r\n").every((l) => Buffer.byteLength(l) <= 75));
  assert.deepEqual(eventTimes({ d: "2027-12-31" }), { allDay: true, start: "20271231", end: "20280101" });
  assert.equal(eventTimes({ d: "2027-12-31", u: "22:30" }).end, "20280101T013000");
  assert.equal(eventTimes({ d: "" }), null);
  assert.equal(icsFor({ id: "x", data: { h: "x" } }), null);
  const g = new URL(googleCalendarLink({ id, data: { h: "Feest", d: "2027-06-12", u: "20:00" } }, "https://pixelgroet.test/u/x"));
  assert.equal(g.searchParams.get("dates"), "20270612T200000/20270612T230000");
  assert.equal(g.searchParams.get("ctz"), "Europe/Amsterdam");
});
