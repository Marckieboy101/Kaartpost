/**
 * What an invitation can do, by what was paid. Prices include 21% VAT.
 * `guests` is how many cards (guests) the invitation is for: it caps the emailed invitations and the replies.
 * There is no free plan: until something is paid, guests cannot open the invitation yet.
 *
 * Two ways to pay:
 * - per card: €2,49 for each guest, bought in any number, and more can be added later. Stored as plan "kaart:<number>".
 * - a package for a fixed number of guests, cheaper per card from about 20 guests up.
 */
export const CARD_PRICE = "2.49";
export const MAX_CARDS = 500;
export const PLANS = {
  "": { name: "Nog niet betaald", price: null, guests: 0, listLimit: Infinity },
  feest: { name: "Feestje", price: "59.95", guests: 50, listLimit: Infinity },
  groot: { name: "Groot feest", price: "124.95", guests: 150, listLimit: Infinity },
  bruiloft: { name: "Bruiloft", price: "224.95", guests: Infinity, listLimit: Infinity },
};

/** "kaart:12" -> 12, anything else -> 0 */
export const cardsIn = (id) => {
  const m = /^kaart:(\d{1,4})$/.exec(String(id || ""));
  return m ? Math.min(Number(m[1]), 9999) : 0;
};
export const isCardPlan = (id) => cardsIn(id) > 0;
export const planOf = (id) => {
  const n = cardsIn(id);
  if (n) return { name: `${n} ${n === 1 ? "losse kaart" : "losse kaarten"}`, price: CARD_PRICE, guests: n, listLimit: Infinity };
  return PLANS[id || ""] || PLANS[""];
};
export const isPaid = (id) => planOf(id).guests > 0;
export const isPackage = (id) => Boolean(id && PLANS[id] && PLANS[id].price);

/**
 * Discount in percent on the packages (not on single cards, which are always €2,49). This is the one place to change it: 0 switches it off.
 * Can also be changed without touching code by setting KORTING_PROCENT in Vercel (for example 0, 10 or 25).
 */
export const KORTING = 20;
export function discount() {
  const raw = process.env.KORTING_PROCENT;
  const v = raw === undefined || raw === "" ? KORTING : Number(raw);
  return Number.isFinite(v) && v >= 0 && v < 100 ? v : 0;
}
const money = (cents) => (cents / 100).toFixed(2);
/**
 * What something costs right now: {value: what Mollie charges, was: the normal price, discount}.
 * `kaart:<n>` is n cards at the card price. Null for anything that cannot be bought.
 */
export function priceOf(id) {
  const n = cardsIn(id);
  if (n) { const v = money(Math.round(parseFloat(CARD_PRICE) * 100) * n); return { value: v, was: v, discount: 0 }; }
  if (!isPackage(id)) return null;
  const d = discount(), cents = Math.round(parseFloat(PLANS[id].price) * 100);
  return { value: money(Math.round((cents * (100 - d)) / 100)), was: PLANS[id].price, discount: d };
}
/** The current prices, for the page: one card, and each package. */
export const prices = () => ({ kaart: priceOf("kaart:1"), ...Object.fromEntries(Object.keys(PLANS).filter(isPackage).map((id) => [id, priceOf(id)])) });

/**
 * What an invitation has after paying for `bought` on top of what it had. Null when that purchase makes no sense
 * (cards on top of a package, or a package that is not bigger than what it has).
 */
export function afterPurchase(current, bought) {
  const add = cardsIn(bought);
  if (add) {
    if (isPackage(current)) return null;
    const total = cardsIn(current) + add;
    return total <= MAX_CARDS ? `kaart:${total}` : null;
  }
  if (!isPackage(bought)) return null;
  return planOf(bought).guests > planOf(current).guests ? bought : null;
}
