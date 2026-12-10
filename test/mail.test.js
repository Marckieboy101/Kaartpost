import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { createApp } from "../server.js";
import { resetStore, store } from "../api/_lib/store.js";

/** stands in for a finished payment */
const setPlan = (id, plan) => store().updateInvite(id, { plan });

process.env.DATA_FILE = ":memory:";
delete process.env.SUPABASE_URL;
let server, base, smtp, inbox = [];

/** A tiny SMTP server that accepts everything and keeps each message, the way Gmail would receive it. */
function fakeSmtp() {
  return net.createServer((sock) => {
    let data = false, buf = "", msg = null;
    sock.write("220 fake ESMTP\r\n");
    sock.on("data", (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf("\r\n")) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (data) {
          if (line === ".") { data = false; inbox.push(msg); sock.write("250 queued\r\n"); }
          else msg.raw += line.replace(/^\.\./, ".") + "\r\n";
          continue;
        }
        const cmd = line.slice(0, 4).toUpperCase();
        if (cmd === "EHLO") sock.write("250-fake\r\n250 AUTH PLAIN\r\n");
        else if (cmd === "AUTH") sock.write(Buffer.from(line.split(" ")[2], "base64").toString().endsWith("\0goed") ? "235 ok\r\n" : "535 bad\r\n");
        else if (cmd === "MAIL") { msg = { from: line, to: "", raw: "" }; sock.write("250 ok\r\n"); }
        else if (cmd === "RCPT") { msg.to = line.match(/<(.*)>/)[1]; sock.write(msg.to.startsWith("bestaatniet") ? "550 no such user\r\n" : "250 ok\r\n"); }
        else if (cmd === "DATA") { data = true; sock.write("354 go\r\n"); }
        else if (cmd === "RSET") sock.write("250 ok\r\n");
        else if (cmd === "QUIT") { sock.write("221 bye\r\n"); sock.end(); }
        else sock.write("502 ?\r\n");
      }
    });
  });
}
/** The plain-text part of a message, decoded. */
const textOf = (m) => Buffer.from(m.raw.split("text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n")[1].split("--")[0].replace(/\s+/g, ""), "base64").toString();

before(async () => {
  smtp = fakeSmtp().listen(0);
  await new Promise((r) => smtp.once("listening", r));
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
  Object.assign(process.env, { SMTP_HOST: "127.0.0.1", SMTP_PORT: String(smtp.address().port), SMTP_SECURE: "false", PUBLIC_BASE_URL: "https://kaartpost.test" });
});
after(() => { server.close(); smtp.close(); delete process.env.PUBLIC_BASE_URL; });
beforeEach(() => { resetStore(); inbox = []; Object.assign(process.env, { GMAIL_USER: "kaartpost@gmail.test", GMAIL_APP_PASSWORD: "goed" }); });

const api = (path, { method = "GET", body, token } = {}) =>
  fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })
    .then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }));
const sample = { theme: "salie", data: { h: "Eva & Daan", d: "2027-06-12", f: "Eva & Daan" } };

test("the maker gets the owner link by email, guests never see the address", async () => {
  const r = await api("/api/invites", { method: "POST", body: { ...sample, ownerEmail: "Eva@Voorbeeld.nl" } });
  assert.equal(r.status, 201);
  assert.equal(r.json.mailed, true);
  assert.equal(inbox.length, 1);
  assert.equal(inbox[0].to, "eva@voorbeeld.nl");
  assert.ok(textOf(inbox[0]).includes(`https://kaartpost.test/beheer/${r.json.invite.id}#sleutel=${r.json.editToken}`));
  assert.match(inbox[0].raw, /Subject: =\?UTF-8\?B\?|Subject: Je beheerlink/);
  const pub = await api(`/api/invites/${r.json.invite.id}`);
  assert.equal(JSON.stringify(pub.json).includes("voorbeeld"), false);
  assert.equal((await api("/api/invites", { method: "POST", body: { ...sample, ownerEmail: "geen adres" } })).status, 400);
});

test("every reply is emailed to the maker", async () => {
  const c = await api("/api/invites", { method: "POST", body: { ...sample, ownerEmail: "eva@voorbeeld.nl" } });
  await setPlan(c.json.invite.id, "kaart:10");
  inbox = [];
  await api(`/api/invites/${c.json.invite.id}/rsvp`, { method: "POST", body: { name: "Sanne", coming: true, count: 2, note: "vegetarisch" } });
  assert.equal(inbox.length, 1);
  const t = textOf(inbox[0]);
  assert.ok(t.includes("Sanne komt met 2 personen"));
  assert.ok(t.includes("vegetarisch"));
  assert.ok(t.includes("2 personen."));
});

test("guests get their own link by email, replies go to the maker", async () => {
  const c = await api("/api/invites", { method: "POST", body: { ...sample, ownerEmail: "eva@voorbeeld.nl" } });
  const { id } = c.json.invite, token = c.json.editToken;
  await setPlan(id, "kaart:10");
  inbox = [];
  const r = await api(`/api/invites/${id}/send`, { method: "POST", token, body: { guests: [{ name: "Oma Ria", email: "ria@voorbeeld.nl" }, { name: "Niemand", email: "bestaatniet@voorbeeld.nl" }, { name: "Dubbel", email: "RIA@voorbeeld.nl" }] } });
  assert.equal(r.status, 200);
  assert.equal(r.json.sent, 1);
  assert.deepEqual(r.json.results.map((x) => x.ok), [true, false]);
  assert.equal(r.json.remaining, 9);
  assert.equal(inbox.length, 1);
  assert.ok(textOf(inbox[0]).includes(`https://kaartpost.test/u/${id}?voor=Oma%20Ria`));
  assert.match(inbox[0].raw, /Reply-To: <eva@voorbeeld.nl>/);
  assert.equal((await api(`/api/invites/${id}/send`, { method: "POST", body: { guests: [{ email: "x@y.nl" }] } })).status, 403);
});

test("nothing is emailed before paying, and never more mails than cards", async () => {
  const c = await api("/api/invites", { method: "POST", body: sample });
  const guests = Array.from({ length: 11 }, (_, i) => ({ name: "Gast " + i, email: `gast${i}@voorbeeld.nl` }));
  const send = (g) => api(`/api/invites/${c.json.invite.id}/send`, { method: "POST", token: c.json.editToken, body: { guests: g } });
  const unpaid = await send(guests.slice(0, 1));
  assert.equal(unpaid.status, 402);
  assert.match(unpaid.json.message, /Kies eerst losse kaarten of een pakket/);
  await setPlan(c.json.invite.id, "kaart:10");
  assert.equal((await send(guests)).status, 402, "11 guests, 10 cards");
  assert.equal(inbox.length, 0);
});

test("without Gmail settings mail is off and nothing breaks", async () => {
  delete process.env.GMAIL_USER;
  const c = await api("/api/invites", { method: "POST", body: { ...sample, ownerEmail: "eva@voorbeeld.nl" } });
  assert.equal(c.status, 201);
  await setPlan(c.json.invite.id, "feest");
  assert.equal(c.json.mailed, false);
  assert.equal((await api("/api/config")).json.mail, "off");
  assert.equal((await api(`/api/invites/${c.json.invite.id}/send`, { method: "POST", token: c.json.editToken, body: { guests: [{ email: "a@b.nl" }] } })).status, 503);
  assert.equal((await api(`/api/invites/${c.json.invite.id}/rsvp`, { method: "POST", body: { name: "Sanne", coming: true } })).status, 201);
});

test("a wrong app password does not break creating an invitation", async () => {
  process.env.GMAIL_APP_PASSWORD = "fout";
  const c = await api("/api/invites", { method: "POST", body: { ...sample, ownerEmail: "eva@voorbeeld.nl" } });
  assert.equal(c.status, 201);
  assert.equal(c.json.mailed, false);
});

test("the mail can show a picture of the card and carry the card as a pdf", async () => {
  const c = await api("/api/invites", { method: "POST", body: sample });
  const { id } = c.json.invite, token = c.json.editToken;
  await setPlan(id, "kaart:20");
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 7)]);
  const pdf = Buffer.from("%PDF-1.4\n% kaart\n%%EOF\n");
  const r = await api(`/api/invites/${id}/send`, { method: "POST", token, body: { guests: [{ name: "Sanne", email: "sanne@voorbeeld.nl" }], preview: "data:image/jpeg;base64," + jpeg.toString("base64"), pdf: pdf.toString("base64") } });
  assert.equal(r.status, 200);
  assert.equal(r.json.sent, 1);
  const raw = inbox[0].raw;
  assert.match(raw, /Content-Type: multipart\/mixed/);
  assert.match(raw, /Content-Type: multipart\/related/);
  assert.match(raw, new RegExp(`Content-ID: <kaart-${id}@pixelgroet>`));
  assert.match(raw, /Content-Disposition: attachment; filename="eva-daan.pdf"/);
  const html = Buffer.from(raw.split("text/html; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n")[1].split("--")[0].replace(/\s+/g, ""), "base64").toString();
  assert.ok(html.includes(`src="cid:kaart-${id}@pixelgroet"`));
  assert.ok(textOf(inbox[0]).includes("als pdf in de bijlage"));
  // the attachment arrives byte for byte
  const att = raw.split('filename="eva-daan.pdf"\r\n\r\n')[1].split("--")[0].replace(/\s+/g, "");
  assert.deepEqual(Buffer.from(att, "base64"), pdf);
});

test("a preview or pdf that is not what it says is refused", async () => {
  const c = await api("/api/invites", { method: "POST", body: sample });
  await setPlan(c.json.invite.id, "kaart:20");
  const send = (extra) => api(`/api/invites/${c.json.invite.id}/send`, { method: "POST", token: c.json.editToken, body: { guests: [{ email: "a@voorbeeld.nl" }], ...extra } });
  assert.equal((await send({ pdf: Buffer.from("<html>").toString("base64") })).status, 400);
  assert.equal((await send({ preview: Buffer.from("GIF89a").toString("base64") })).status, 400);
  const many = Array.from({ length: 11 }, (_, i) => ({ email: `g${i}@voorbeeld.nl` }));
  const r = await api(`/api/invites/${c.json.invite.id}/send`, { method: "POST", token: c.json.editToken, body: { guests: many, pdf: Buffer.from("%PDF-1.4").toString("base64") } });
  assert.equal(r.status, 400);
  assert.match(r.json.message, /maximaal 10/);
  assert.equal(inbox.length, 0);
});
