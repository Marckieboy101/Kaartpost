import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../server.js";
import { resetStore, store } from "../api/_lib/store.js";

process.env.DATA_FILE = ":memory:";
delete process.env.SUPABASE_URL;
let server, base;

before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());
beforeEach(() => { resetStore(); delete process.env.MOLLIE_API_KEY; delete process.env.KORTING_PROCENT; });

const api = (path, { method = "GET", body, token, form } = {}) =>
  fetch(base + path, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), "Content-Type": form ? "application/x-www-form-urlencoded" : "application/json" },
    body: form ? new URLSearchParams(form).toString() : body ? JSON.stringify(body) : undefined,
  }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }));

const sample = { theme: "salie", data: { h: "Eva & Daan", a: "familie", d: "2027-06-12", f: "Eva & Daan" } };
async function newInvite() { const r = await api("/api/invites", { method: "POST", body: sample }); return { id: r.json.invite.id, token: r.json.editToken }; }

test("creates an invitation and serves it publicly without the token", async () => {
  const r = await api("/api/invites", { method: "POST", body: sample });
  assert.equal(r.status, 201);
  assert.match(r.json.invite.id, /^[0-9A-Za-z]{10}$/);
  assert.ok(r.json.editToken.length > 20);
  const g = await api(`/api/invites/${r.json.invite.id}`);
  assert.equal(g.status, 200);
  assert.equal(g.json.invite.data.h, "Eva & Daan");
  assert.equal(g.json.invite.plan, "");
  assert.equal(JSON.stringify(g.json).includes("token"), false);
});

test("rejects bad input", async () => {
  assert.equal((await api("/api/invites", { method: "POST", body: { theme: "../x", data: sample.data } })).status, 400);
  assert.equal((await api("/api/invites", { method: "POST", body: { theme: "salie", data: { a: "no title" } } })).status, 400);
  assert.equal((await api("/api/invites/nope!")).status, 404);
});

test("only the owner can edit and read replies", async () => {
  const { id, token } = await newInvite();
  const changed = { theme: "bordeaux", data: { ...sample.data, h: "Anne & Michiel" } };
  assert.equal((await api(`/api/invites/${id}`, { method: "PUT", body: changed })).status, 403);
  assert.equal((await api(`/api/invites/${id}`, { method: "PUT", body: changed, token: "wrong" })).status, 403);
  const ok = await api(`/api/invites/${id}`, { method: "PUT", body: { ...changed, plan: "bruiloft" }, token });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.invite.theme, "bordeaux");
  assert.equal(ok.json.invite.plan, "", "plan cannot be set by editing");
  assert.equal((await api(`/api/invites/${id}/rsvps`)).status, 403);
});

test("guests reply without an account and the owner sees totals", async () => {
  const { id, token } = await newInvite();
  assert.equal((await api(`/api/invites/${id}/rsvp`, { method: "POST", body: { name: "Sanne", coming: true, count: 2, note: "vegetarisch" } })).status, 201);
  assert.equal((await api(`/api/invites/${id}/rsvp`, { method: "POST", body: { name: "Oma Ria", coming: false } })).status, 201);
  assert.equal((await api(`/api/invites/${id}/rsvp`, { method: "POST", body: { name: "" } })).status, 400);
  const r = await api(`/api/invites/${id}/rsvps`, { token });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.totals, { replies: 2, coming: 1, notComing: 1, people: 2 });
  assert.equal(r.json.rsvps[0].name, "Sanne");
  assert.equal(r.json.rsvps[0].note, "vegetarisch");
  assert.equal(r.json.rsvps[1].count, 0);
});

test("the free plan lists the first 10 replies but counts all", async () => {
  const { id, token } = await newInvite();
  for (let i = 0; i < 12; i++) await store().addRsvp({ id: "r" + i, invite_id: id, name: "Gast " + i, coming: true, count: 1, note: "" });
  const r = await api(`/api/invites/${id}/rsvps`, { token });
  assert.equal(r.json.rsvps.length, 10);
  assert.equal(r.json.hidden, 2);
  assert.equal(r.json.totals.people, 12);
});

test("checkout is refused while payments are off", async () => {
  const { id, token } = await newInvite();
  const r = await api(`/api/invites/${id}/checkout`, { method: "POST", body: { plan: "feest" }, token });
  assert.equal(r.status, 503);
  assert.equal((await api("/api/config")).json.payments, "off");
});

test("a paid Mollie payment unlocks the plan, a forged webhook does not", async () => {
  const { id, token } = await newInvite();
  process.env.MOLLIE_API_KEY = "test_dummy";
  const realFetch = globalThis.fetch;
  let status = "open";
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith("https://api.mollie.com/v2/payments")) {
      const created = init?.method === "POST" ? JSON.parse(init.body) : null;
      if (created) assert.equal(created.amount.value, "6.36", "Feestje with 20% discount");
      return new Response(JSON.stringify({ id: "tr_test123", status, metadata: created?.metadata || { inviteId: id, plan: "feest" }, _links: { checkout: { href: "https://www.mollie.com/checkout/test" } } }), { status: 201 });
    }
    return realFetch(url, init);
  };
  try {
    const c = await api(`/api/invites/${id}/checkout`, { method: "POST", body: { plan: "feest", method: "ideal" }, token });
    assert.equal(c.status, 201);
    assert.equal(c.json.checkoutUrl, "https://www.mollie.com/checkout/test");
    await api("/api/mollie-webhook", { method: "POST", form: { id: "tr_unknown" } });
    await api("/api/mollie-webhook", { method: "POST", form: { id: "tr_test123" } });
    assert.equal((await api(`/api/invites/${id}`)).json.invite.plan, "", "not paid yet");
    status = "paid";
    await api("/api/mollie-webhook", { method: "POST", form: { id: "tr_test123" } });
    assert.equal((await api(`/api/invites/${id}`)).json.invite.plan, "feest");
    assert.equal((await api(`/api/invites/${id}/checkout`, { method: "POST", body: { plan: "feest" }, token })).status, 409);
  } finally { globalThis.fetch = realFetch; }
});

test("the discount is set on the server and is what Mollie charges", async () => {
  let c = (await api("/api/config")).json;
  assert.equal(c.discount, 20);
  assert.deepEqual(c.prices.feest, { value: "6.36", was: "7.95", discount: 20 });
  assert.equal(c.prices.groot.value, "11.96");
  assert.equal(c.prices.bruiloft.value, "23.96");
  process.env.KORTING_PROCENT = "0";
  c = (await api("/api/config")).json;
  assert.equal(c.discount, 0);
  assert.equal(c.prices.bruiloft.value, "29.95");
  process.env.KORTING_PROCENT = "nonsense";
  assert.equal((await api("/api/config")).json.discount, 0, "a bad value switches the discount off rather than breaking prices");
});

test("a payment for a different amount does not unlock the plan", async () => {
  const { id, token } = await newInvite();
  process.env.MOLLIE_API_KEY = "test_dummy";
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith("https://api.mollie.com/v2/payments")) {
      const created = init?.method === "POST" ? JSON.parse(init.body) : null;
      return new Response(JSON.stringify({ id: "tr_cheap", status: "paid", amount: { value: created ? created.amount.value : "0.01", currency: "EUR" }, metadata: { inviteId: id, plan: "feest" }, _links: { checkout: { href: "https://www.mollie.com/checkout/test" } } }), { status: 201 });
    }
    return realFetch(url, init);
  };
  try {
    assert.equal((await api(`/api/invites/${id}/checkout`, { method: "POST", body: { plan: "feest" }, token })).status, 201);
    await api("/api/mollie-webhook", { method: "POST", form: { id: "tr_cheap" } });
    assert.equal((await api(`/api/invites/${id}`)).json.invite.plan, "");
  } finally { globalThis.fetch = realFetch; }
});
