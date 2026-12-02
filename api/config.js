import { handle, send } from "./_lib/http.js";
import { mailMode } from "./_lib/mail.js";
import { paymentsMode } from "./_lib/mollie.js";
import { discount, prices } from "./_lib/plans.js";
import { store } from "./_lib/store.js";

/** GET /api/config — lets the page know whether payments are off, in test mode, or live, whether the site can send mail, and the current prices. */
export default handle({
  async GET(req, res) {
    send(res, 200, { payments: paymentsMode(), mail: mailMode(), storage: store().kind, discount: discount(), prices: prices() });
  },
});
