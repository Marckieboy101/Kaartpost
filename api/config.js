import { handle, send } from "./_lib/http.js";
import { paymentsMode } from "./_lib/mollie.js";
import { store } from "./_lib/store.js";

/** GET /api/config — lets the page know whether payments are off, in test mode, or live. */
export default handle({
  async GET(req, res) {
    send(res, 200, { payments: paymentsMode(), storage: store().kind });
  },
});
