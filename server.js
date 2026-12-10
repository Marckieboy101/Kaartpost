/**
 * Local development server: serves public/ and runs the api/ handlers the way Vercel does.
 * Run with `npm run dev`, then open http://localhost:3000
 */
import { createServer } from "node:http";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".ico": "image/x-icon" };

/** Same order Vercel uses: exact files first, then [param] segments. */
const ROUTES = [
  [/^\/api\/config$/, "api/config.js", []],
  [/^\/api\/mollie-webhook$/, "api/mollie-webhook.js", []],
  [/^\/api\/cron\/reminders$/, "api/cron/reminders.js", []],
  [/^\/api\/invites$/, "api/invites/index.js", []],
  [/^\/api\/invites\/([^/]+)$/, "api/invites/[id].js", ["id"]],
  [/^\/api\/invites\/([^/]+)\/(rsvp|rsvps|checkout|send|remind|agenda)$/, null, ["id"]],
];

export function createApp() {
  return createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    for (const [re, file, names] of ROUTES) {
      const m = url.pathname.match(re);
      if (!m) continue;
      const target = file || `api/invites/[id]/${m[2]}.js`;
      req.query = Object.fromEntries(url.searchParams);
      names.forEach((n, i) => (req.query[n] = decodeURIComponent(m[i + 1])));
      const mod = await import(pathToFileURL(path.join(root, target)).href);
      return mod.default(req, res);
    }
    if (url.pathname.startsWith("/api/")) { res.statusCode = 404; return res.end("{}"); }
    // static files, with /u/* and /beheer/* falling back to the app page (see vercel.json)
    let file = path.join(root, "public", path.normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, ""));
    if (!file.startsWith(path.join(root, "public"))) file = path.join(root, "public", "index.html");
    try {
      const stat = await fs.stat(file);
      if (stat.isDirectory()) file = path.join(file, "index.html");
      await fs.access(file);
    } catch { file = path.join(root, "public", "index.html"); }
    res.setHeader("Content-Type", TYPES[path.extname(file)] || "application/octet-stream");
    res.end(await fs.readFile(file));
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  createApp().listen(PORT, () => console.log(`Pixelgroet draait op http://localhost:${PORT}`));
}
