/** Prices include 21% VAT. `guests` caps personal links; `listLimit` caps the visible RSVP list. */
export const PLANS = {
  "": { name: "Proef", price: null, guests: 10, listLimit: 10, rank: 0 },
  feest: { name: "Feestje", price: "7.95", guests: 50, listLimit: Infinity, rank: 1 },
  groot: { name: "Groot feest", price: "14.95", guests: 150, listLimit: Infinity, rank: 2 },
  bruiloft: { name: "Bruiloft", price: "29.95", guests: Infinity, listLimit: Infinity, rank: 3 },
};
export const planOf = (id) => PLANS[id || ""] || PLANS[""];
export const isPaidPlan = (id) => Boolean(id && PLANS[id] && PLANS[id].price);
