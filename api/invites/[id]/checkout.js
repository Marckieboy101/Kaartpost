import { baseUrl, fail, handle, readBody, send } from "../../_lib/http.js";
import { loadInvite } from "../../_lib/invites.js";
import { createPayment, paymentsMode } from "../../_lib/mollie.js";
import { isPaidPlan, planOf, priceOf } from "../../_lib/plans.js";
import { store } from "../../_lib/store.js";

const METHODS = new Set(["ideal", "creditcard", "bancontact", "applepay"]);

/** POST /api/invites/:id/checkout  {plan, method?}  (owner) -> {checkoutUrl}. The plan is only set by the webhook once Mollie says "paid". */
export default handle({
  async POST(req, res) {
    const row = await loadInvite(req, res, { owner: true });
    if (!row) return;
    if (paymentsMode() === "off") return fail(res, 503, "payments_off", "Betalen is nog niet ingesteld op deze site.");
    const body = await readBody(req, 2000);
    const planId = String(body.plan || "");
    if (!isPaidPlan(planId)) return fail(res, 400, "bad_plan", "Kies een bestaand pakket.");
    if (planOf(row.plan).rank >= planOf(planId).rank) return fail(res, 409, "already_has_plan", "Deze uitnodiging heeft dit pakket of een groter pakket al.");
    // the amount is always worked out here, with the current discount; the page never decides what is charged
    const plan = planOf(planId), price = priceOf(planId), base = baseUrl(req);
    const payment = await createPayment({
      amount: { currency: "EUR", value: price.value },
      description: `Kaartpost ${plan.name}${price.discount ? ` (${price.discount}% korting)` : ""}: ${String(row.data?.h || "uitnodiging").slice(0, 60)}`,
      redirectUrl: `${base}/beheer/${row.id}?betaald=1`,
      webhookUrl: `${base}/api/mollie-webhook`,
      method: METHODS.has(body.method) ? body.method : undefined,
      metadata: { inviteId: row.id, plan: planId },
      locale: "nl_NL",
    });
    await store().createPayment({ id: payment.id, invite_id: row.id, plan: planId, amount: price.value, status: payment.status });
    send(res, 201, { checkoutUrl: payment._links?.checkout?.href, mode: paymentsMode() });
  },
});
