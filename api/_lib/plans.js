/** Prices include 21% VAT. `guests` caps personal links; `listLimit` caps the visible RSVP list. */
export const PLANS = {
  "": { name: "Proef", price: null, guests: 10, listLimit: 10, rank: 0 },
  feest: { name: "Feestje", price: "7.95", guests: 50, listLimit: Infinity, rank: 1 },
  groot: { name: "Groot feest", price: "14.95", guests: 150, listLimit: Infinity, rank: 2 },
  bruiloft: { name: "Bruiloft", price: "29.95", guests: Infinity, listLimit: Infinity, rank: 3 },
};
export const planOf = (id) => PLANS[id || ""] || PLANS[""];
export const isPaidPlan = (id) => Boolean(id && PLANS[id] && PLANS[id].price);

/**
 * Discount in percent on every paid plan. This is the one place to change it: 0 switches it off.
 * Can also be changed without touching code by setting KORTING_PROCENT in Vercel (for example 0, 10 or 25).
 */
export const KORTING = 20;
export function discount() {
  const raw = process.env.KORTING_PROCENT;
  const v = raw === undefined || raw === "" ? KORTING : Number(raw);
  return Number.isFinite(v) && v >= 0 && v < 100 ? v : 0;
}
/** What a plan costs right now: {value: what Mollie charges, was: the normal price, discount}. Null for the free plan. */
export function priceOf(id) {
  const plan = planOf(id);
  if (!id || !plan.price) return null;
  const d = discount(), cents = Math.round(parseFloat(plan.price) * 100);
  return { value: (Math.round((cents * (100 - d)) / 100) / 100).toFixed(2), was: plan.price, discount: d };
}
/** All paid plans' current prices, for the page. */
export const prices = () => Object.fromEntries(Object.keys(PLANS).filter(isPaidPlan).map((id) => [id, priceOf(id)]));
