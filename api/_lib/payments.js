import { getPayment } from "./mollie.js";
import { afterPurchase } from "./plans.js";
import { store } from "./store.js";

/**
 * Asks Mollie how a payment stands and, once it is paid, gives the invitation what was bought.
 * Used by the webhook (Mollie tells us) and by the owner's page after paying (we ask ourselves), so a webhook that
 * does not arrive (for example on a protected preview deployment) never leaves a paid invitation locked.
 * Only what Mollie itself reports counts; a payment is counted once.
 */
export async function settlePayment(id) {
  const known = await store().getPayment(id);
  if (!known || known.status === "paid") return known;
  const payment = await getPayment(id);
  // the paid amount must be the amount this site asked for (so a changed discount can never unlock a plan for less)
  const amountOk = !payment.amount || payment.amount.value === known.amount;
  const inviteId = payment.metadata?.inviteId, planId = payment.metadata?.plan;
  const counts = payment.status === "paid" && amountOk && inviteId === known.invite_id && planId === known.plan;
  if (payment.status !== "paid") { await store().updatePayment(id, { status: payment.status }); return { ...known, status: payment.status }; }
  // claim the payment first: if the webhook and the owner's page check at the same moment, only one of them counts it
  if (!(await store().claimPaid(id))) return { ...known, status: "paid" };
  if (counts) {
    const invite = await store().getInvite(inviteId);
    const next = invite && afterPurchase(invite.plan, planId);
    if (next) await store().updateInvite(inviteId, { plan: next });
  }
  return { ...known, status: payment.status };
}
