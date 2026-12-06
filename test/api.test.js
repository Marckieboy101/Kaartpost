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
/** stands in for a finished payment */
const setPlan = (id, plan) => store().updateInvite(id, { plan });
/** a fake Mollie: payments are created as asked and report `state.status` */
function fakeMollie(id, state) {
  const realFetch = globalThis.fetch, made = new Map();
  let n = 0;
  globalThis.fetch = async (url, init) => {
    if (!String(url).startsWith("https://api.mollie.com/v2/payments")) return realFetch(url, init);
    if (init?.method === "POST") { const p = JSON.parse(init.body), pid = "tr_fake" + ++n; made.set(pid, p); state.last = p;
      return new Response(JSON.stringify({ id: pid, status: "open", metadata: p.metadata, amount: p.amount, _links: { checkout: { href: "https://www.mollie.com/checkout/test" } } }), { status: 201 }); }
    const pid = String(url).split("/").pop(), p = made.get(pid);
    return new Response(JSON.stringify({ id: pid, status: state.status, metadata: p?.metadata, amount: p?.amount }), { status: 200 });
  };
  return () => { globalThis.fetch = realFetch; };
}

test("creates an invitation; guests can open it only once it is paid", async () => {
  const r = await api("/api/invites", { method: "POST", body: sample });
  assert.equal(r.status, 201);
  assert.match(r.json.invite.id, /^[0-9A-Za-z]{10}$/);
  assert.ok(r.json.editToken.length > 20);
  assert.equal((await api(`/api/invites/${r.json.invite.id}`)).status, 402, "there is no free plan: not paid, not visible");
  assert.equal((await api(`/api/invites/${r.json.invite.id}`, { token: r.json.editToken })).status, 200, "the maker can always see it");
  assert.equal((await api(`/api/invites/${r.json.invite.id}`, { token: "wrong" })).status, 402);
  const g = await api(`/api/invites/${r.json.invite.id}`, { token: r.json.editToken });
  assert.equal(g.status, 200);
  assert.equal(g.json.invite.data.h, "Eva & Daan");
  assert.equal(g.json.invite.plan, "");
  assert.equal(JSON.stringify(g.json).includes("token"), false);
  await setPlan(r.json.invite.id, "kaart:5");
  assert.equal((await api(`/api/invites/${r.json.invite.id}`)).status, 200);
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
  assert.equal((await api(`/api/invites/${id}/rsvp`, { method: "POST", body: { name: "Sanne", coming: true } })).status, 402, "no replies before paying");
  await setPlan(id, "kaart:5");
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

test("single cards: one reply per card, and the owner sees them all", async () => {
  const { id, token } = await newInvite();
  await setPlan(id, "kaart:3");
  for (const name of ["An", "Bo", "Cas"]) assert.equal((await api(`/api/invites/${id}/rsvp`, { method: "POST", body: { name, coming: true, count: 2 } })).status, 201);
  assert.equal((await api(`/api/invites/${id}/rsvp`, { method: "POST", body: { name: "Dirk", coming: true } })).status, 409, "three cards, three replies");
  const r = await api(`/api/invites/${id}/rsvps`, { token });
  assert.equal(r.json.rsvps.length, 3);
  assert.equal(r.json.hidden, 0);
  assert.equal(r.json.totals.people, 6);
});

test("buying cards adds them up, a repeated webhook counts once, and a package replaces them", async () => {
  const { id, token } = await newInvite();
  process.env.MOLLIE_API_KEY = "test_dummy";
  const state = { status: "open" }, restore = fakeMollie(id, state);
  const buy = (body) => api(`/api/invites/${id}/checkout`, { method: "POST", body, token });
  const paid = async (pid) => { state.status = "paid"; await api("/api/mollie-webhook", { method: "POST", form: { id: pid } }); };
  const plan = async () => (await api(`/api/invites/${id}`, { token })).json.invite.plan;
  try {
    assert.equal((await buy({ plan: "kaart", cards: 0 })).status, 400);
    assert.equal((await buy({ plan: "kaart", cards: 501 })).status, 400);
    assert.equal((await buy({ plan: "kaart", cards: 12 })).status, 201);
    assert.equal(state.last.amount.value, "29.88", "12 x 2.49, no discount on single cards");
    assert.equal(state.last.metadata.plan, "kaart:12");
    await paid("tr_fake1"); await paid("tr_fake1");
    assert.equal(await plan(), "kaart:12", "the second webhook call does not add 12 more");
    state.status = "open";
    assert.equal((await buy({ plan: "kaart", cards: 3 })).status, 201);
    assert.equal(state.last.amount.value, "7.47");
    await paid("tr_fake2");
    assert.equal(await plan(), "kaart:15");
    state.status = "open";
    assert.equal((await buy({ plan: "feest" })).status, 201);
    await paid("tr_fake3");
    assert.equal(await plan(), "feest");
    assert.equal((await buy({ plan: "kaart", cards: 5 })).status, 409, "no single cards on top of a package");
  } finally { restore(); }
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
      if (created) assert.equal(created.amount.value, "47.96", "Feestje with 20% discount");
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
    assert.equal((await api(`/api/invites/${id}`, { token })).json.invite.plan, "", "not paid yet");
    status = "paid";
    await api("/api/mollie-webhook", { method: "POST", form: { id: "tr_test123" } });
    assert.equal((await api(`/api/invites/${id}`)).json.invite.plan, "feest");
    assert.equal((await api(`/api/invites/${id}/checkout`, { method: "POST", body: { plan: "feest" }, token })).status, 409);
  } finally { globalThis.fetch = realFetch; }
});

test("the discount is set on the server and is what Mollie charges", async () => {
  let c = (await api("/api/config")).json;
  assert.equal(c.discount, 20);
  assert.deepEqual(c.prices.feest, { value: "47.96", was: "59.95", discount: 20 });
  assert.equal(c.prices.groot.value, "99.96");
  assert.equal(c.prices.bruiloft.value, "179.96");
  assert.deepEqual(c.prices.kaart, { value: "2.49", was: "2.49", discount: 0 });
  process.env.KORTING_PROCENT = "0";
  c = (await api("/api/config")).json;
  assert.equal(c.discount, 0);
  assert.equal(c.prices.bruiloft.value, "224.95");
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
    assert.equal((await api(`/api/invites/${id}`, { token })).json.invite.plan, "");
  } finally { globalThis.fetch = realFetch; }
});
