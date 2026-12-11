import { baseUrl, fail, handle, readBody, send } from "../../_lib/http.js";
import { loadInvite } from "../../_lib/invites.js";
import { createPayment, paymentsMode } from "../../_lib/mollie.js";
import { MAX_CARDS, afterPurchase, cardsIn, isPackage, planOf, priceOf } from "../../_lib/plans.js";
import { settlePayment } from "../../_lib/payments.js";
import { store } from "../../_lib/store.js";

const METHODS = new Set(["ideal", "creditcard", "bancontact", "applepay"]);

/** POST /api/invites/:id/checkout  {plan, cards?, method?}  (owner) -> {checkoutUrl}. The plan is only set by the webhook once Mollie says "paid". */
export default handle({
  /**
   * GET /api/invites/:id/checkout  (owner) -> {plan}. Checks the invitation's unfinished payments with Mollie.
   * The page calls this after coming back from Mollie, so the plan is right even if the webhook is late or never arrives.
   */
  async GET(req, res) {
    const row = await loadInvite(req, res, { owner: true });
    if (!row) return;
    if (paymentsMode() !== "off") {
      const open = (await store().listPayments(row.id)).filter((p) => !["paid", "failed", "canceled", "expired"].includes(p.status)).slice(0, 5);
      for (const p of open) await settlePayment(p.id).catch((e) => console.error("settle", p.id, e.message));
    }
    const fresh = await store().getInvite(row.id);
    send(res, 200, { plan: fresh?.plan || "" });
  },
  async POST(req, res) {
    const row = await loadInvite(req, res, { owner: true });
    if (!row) return;
    if (paymentsMode() === "off") return fail(res, 503, "payments_off", "Betalen is nog niet ingesteld op deze site.");
    const body = await readBody(req, 2000);
    // either a package ({plan: "feest"}) or a number of single cards ({plan: "kaart", cards: 12})
    const cards = Math.floor(Number(body.cards));
    const planId = body.plan === "kaart" ? (cards >= 1 && cards <= MAX_CARDS ? `kaart:${cards}` : "") : String(body.plan || "");
    if (body.plan === "kaart" && !planId) return fail(res, 400, "bad_cards", `Kies tussen 1 en ${MAX_CARDS} kaarten.`);
    if (!isPackage(planId) && !cardsIn(planId)) return fail(res, 400, "bad_plan", "Kies losse kaarten of een bestaand pakket.");
    if (!afterPurchase(row.plan, planId)) return fail(res, 409, "already_has_plan", isPackage(row.plan)
      ? "Deze uitnodiging heeft dit pakket of een groter pakket al."
      : `Je kunt in totaal maximaal ${MAX_CARDS} losse kaarten hebben. Kies een pakket voor meer gasten.`);
    // the amount is always worked out here, with the current discount; the page never decides what is charged
    const plan = planOf(planId), price = priceOf(planId), base = baseUrl(req);
    // the language the maker uses on the site, so Mollie's payment page matches it
    const en = body.lang === "en";
    let payment;
    try {
      payment = await createPayment({
        amount: { currency: "EUR", value: price.value },
        description: en
          ? `Pixelgroet ${plan.name}${price.discount ? ` (${price.discount}% off)` : ""}: ${String(row.data?.h || "invitation").slice(0, 60)}`
          : `Pixelgroet ${plan.name}${price.discount ? ` (${price.discount}% korting)` : ""}: ${String(row.data?.h || "uitnodiging").slice(0, 60)}`,
        redirectUrl: `${base}/beheer/${row.id}?betaald=1`,
        webhookUrl: `${base}/api/mollie-webhook`,
        method: METHODS.has(body.method) ? body.method : undefined,
        metadata: { inviteId: row.id, plan: planId },
        locale: en ? "en_US" : "nl_NL",
      });
    } catch (e) {
      // most often: a payment method that is not switched on in the Mollie dashboard, or a wrong API key
      console.error("mollie create", e.message);
      const methodOff = /method/i.test(e.message);
      return fail(res, 502, "mollie_error", methodOff
        ? "Deze betaalmethode staat nog niet aan. Kies een andere, bijvoorbeeld iDEAL."
        : "Mollie kon de betaling nu niet starten. Probeer het zo nog eens.");
    }
    await store().createPayment({ id: payment.id, invite_id: row.id, plan: planId, amount: price.value, status: payment.status });
    send(res, 201, { checkoutUrl: payment._links?.checkout?.href, mode: paymentsMode() });
  },
});
