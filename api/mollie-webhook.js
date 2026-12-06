import { handle, readBody, send } from "./_lib/http.js";
import { getPayment } from "./_lib/mollie.js";
import { afterPurchase } from "./_lib/plans.js";
import { store } from "./_lib/store.js";

/**
 * POST /api/mollie-webhook  (form: id=tr_...)
 * Mollie only sends the payment id; the status is always fetched from Mollie itself, so a forged call changes nothing.
 */
export default handle({
  async POST(req, res) {
    const { id } = await readBody(req, 2000);
    if (!/^tr_[A-Za-z0-9]+$/.test(String(id || ""))) return send(res, 200, { ok: true });
    const known = await store().getPayment(id);
    if (!known) return send(res, 200, { ok: true });
    // a payment that already counted is never counted again (Mollie may call more than once; cards would otherwise add up twice)
    if (known.status === "paid") return send(res, 200, { ok: true });
    const payment = await getPayment(id);
    await store().updatePayment(id, { status: payment.status });
    const inviteId = payment.metadata?.inviteId, planId = payment.metadata?.plan;
    // the paid amount must be the amount this site asked for (so a changed discount can never unlock a plan for less)
    const amountOk = !payment.amount || payment.amount.value === known.amount;
    if (payment.status === "paid" && amountOk && inviteId === known.invite_id && planId === known.plan) {
      const invite = await store().getInvite(inviteId);
      const next = invite && afterPurchase(invite.plan, planId);
      if (next) await store().updateInvite(inviteId, { plan: next });
    }
    send(res, 200, { ok: true });
  },
});
