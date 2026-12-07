import { handle, readBody, send } from "./_lib/http.js";
import { settlePayment } from "./_lib/payments.js";

/**
 * POST /api/mollie-webhook  (form: id=tr_...)
 * Mollie only sends the payment id; the status is always fetched from Mollie itself, so a forged call changes nothing.
 * An error answers 500, so Mollie tries again later.
 */
export default handle({
  async POST(req, res) {
    const { id } = await readBody(req, 2000);
    if (/^tr_[A-Za-z0-9]+$/.test(String(id || ""))) await settlePayment(id);
    send(res, 200, { ok: true });
  },
});
