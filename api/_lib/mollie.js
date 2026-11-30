/** Minimal Mollie Payments API client (https://docs.mollie.com/reference/create-payment). */
const API = "https://api.mollie.com/v2";

export const paymentsMode = () => {
  const key = process.env.MOLLIE_API_KEY || "";
  return key.startsWith("live_") ? "live" : key.startsWith("test_") ? "test" : "off";
};

async function call(method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${process.env.MOLLIE_API_KEY}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(`mollie ${res.status}: ${data.detail || data.title || "error"}`), { mollie: data });
  return data;
}

export const createPayment = (body) => call("POST", "/payments", body);
export const getPayment = (id) => call("GET", `/payments/${encodeURIComponent(id)}`);
