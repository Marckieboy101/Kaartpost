/**
 * Sending email through Gmail (SMTP with an app password), without dependencies.
 * Set GMAIL_USER and GMAIL_APP_PASSWORD to switch it on. Without them mail is off and the site
 * falls back to "open in your own mail program" links.
 * SMTP_HOST / SMTP_PORT / SMTP_SECURE=false exist only so tests can point at a fake server.
 */
import net from "node:net";
import tls from "node:tls";
import { randomBytes } from "node:crypto";

export const mailMode = () => (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD ? "gmail" : "off");

const b64 = (s) => Buffer.from(String(s), "utf8").toString("base64");
const wrap = (s) => s.replace(/.{1,76}/g, "$&\r\n");
/** RFC 2047 encoding for headers with accents or emoji. */
const word = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);
const cleanHeader = (s) => String(s ?? "").replace(/[\r\n]+/g, " ").trim();
export const validEmail = (s) => typeof s === "string" && s.length <= 200 && /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/.test(s);
const addr = (name, email) => (name ? `"${word(cleanHeader(name).replace(/"/g, "'"))}" <${email}>` : `<${email}>`);

const b64buf = (buf) => Buffer.from(buf).toString("base64");
const fileName = (s) => cleanHeader(s).replace(/[^\w.\- ]+/g, "").slice(0, 80) || "bijlage";

/**
 * One message: text + HTML, optionally with inline images (shown in the HTML via cid:) and
 * attachments (such as the card as a PDF). inline/attachments: [{ cid?, filename, type, data: Buffer }].
 */
export function buildMessage({ from, fromName, to, replyTo, subject, text, html, inline = [], attachments = [] }) {
  const id = randomBytes(12).toString("hex");
  const filePart = (f, disposition) => [
    `Content-Type: ${f.type}; name="${fileName(f.filename)}"`,
    "Content-Transfer-Encoding: base64",
    ...(f.cid ? [`Content-ID: <${f.cid}>`] : []),
    `Content-Disposition: ${disposition}; filename="${fileName(f.filename)}"`,
    "",
    wrap(b64buf(f.data)),
  ];
  const multipart = (kind, boundary, parts) => [
    `Content-Type: multipart/${kind}; boundary="${boundary}"`,
    "",
    ...parts.flatMap((p) => [`--${boundary}`, ...p]),
    `--${boundary}--`,
  ];
  let body = multipart("alternative", "kpa" + id, [
    ["Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: base64", "", wrap(b64(text))],
    ["Content-Type: text/html; charset=utf-8", "Content-Transfer-Encoding: base64", "", wrap(b64(html))],
  ]);
  if (inline.length) body = multipart("related", "kpr" + id, [body, ...inline.map((f) => filePart(f, "inline"))]);
  if (attachments.length) body = multipart("mixed", "kpm" + id, [body, ...attachments.map((f) => filePart(f, "attachment"))]);
  const lines = [
    `From: ${addr(fromName, from)}`,
    `To: <${to}>`,
    ...(replyTo ? [`Reply-To: <${replyTo}>`] : []),
    `Subject: ${word(cleanHeader(subject))}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${randomBytes(16).toString("hex")}@${from.split("@")[1]}>`,
    "MIME-Version: 1.0",
    ...body,
  ];
  return lines.join("\r\n");
}

/** One SMTP conversation per call: connect, log in, send each message, quit. */
export async function sendMails(messages) {
  if (mailMode() === "off") throw Object.assign(new Error("mail_off"), { status: 503 });
  const user = process.env.GMAIL_USER, pass = String(process.env.GMAIL_APP_PASSWORD).replace(/\s+/g, "");
  const host = process.env.SMTP_HOST || "smtp.gmail.com", port = Number(process.env.SMTP_PORT || 465);
  const secure = process.env.SMTP_SECURE !== "false";
  const sock = secure ? tls.connect({ host, port, servername: host }) : net.connect({ host, port });
  sock.setEncoding("utf8");
  sock.setTimeout(20000, () => sock.destroy(new Error("smtp timeout")));

  let buf = "", waiting = null;
  const replies = [];
  sock.on("data", (chunk) => {
    buf += chunk;
    let m;
    // a complete reply ends with a line "NNN text" (a space, not a dash, after the code)
    while ((m = buf.match(/^(?:\d{3}-[^\n]*\n)*(\d{3}) [^\n]*\n/))) {
      replies.push({ code: Number(m[1]), text: m[0] });
      buf = buf.slice(m[0].length);
    }
    if (waiting && replies.length) { const w = waiting; waiting = null; w.resolve(replies.shift()); }
  });
  const failed = new Promise((_, reject) => sock.once("error", reject));
  failed.catch(() => {});
  const next = () => Promise.race([failed, new Promise((resolve, reject) => {
    if (replies.length) return resolve(replies.shift());
    waiting = { resolve, reject };
  })]);
  const cmd = async (line, ok) => {
    if (line !== null) sock.write(line + "\r\n");
    const r = await next();
    if (!ok.includes(r.code)) throw new Error(`smtp ${line === null ? "greeting" : line.split(" ")[0]}: ${r.text.trim()}`);
    return r;
  };

  const results = [];
  try {
    await cmd(null, [220]);
    await cmd("EHLO pixelgroet", [250]);
    await cmd("AUTH PLAIN " + Buffer.from(`\0${user}\0${pass}`).toString("base64"), [235]);
    for (const msg of messages) {
      try {
        await cmd(`MAIL FROM:<${user}>`, [250]);
        await cmd(`RCPT TO:<${msg.to}>`, [250, 251]);
        await cmd("DATA", [354]);
        const body = buildMessage({ ...msg, from: user }).replace(/^\./gm, "..");
        await cmd(body + "\r\n.", [250]);
        results.push({ to: msg.to, ok: true });
      } catch (e) {
        results.push({ to: msg.to, ok: false, error: e.message });
        await cmd("RSET", [250]).catch(() => {});
      }
    }
    await cmd("QUIT", [221]).catch(() => {});
  } finally {
    sock.destroy();
  }
  return results;
}

/** Sends one message; never throws, so a mail problem never breaks the request that triggered it. */
export async function trySend(msg) {
  if (mailMode() === "off" || !validEmail(msg.to)) return false;
  try { return (await sendMails([msg]))[0]?.ok === true; }
  catch (e) { console.error("mail failed:", e.message); return false; }
}
