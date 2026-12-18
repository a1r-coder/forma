// The owner's statistics, as a separate web page at /admin (not part of the Mini App).
// Login goes through Telegram: the page shows a link that opens the bot with a
// one-time code; when someone listed in ADMIN_IDS sends it, the page logs in.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { config } from "./config.ts";
import { store } from "./store.ts";
import { bot, botUsername } from "./bot.ts";

export const isAdmin = (id: number) => config.adminIds.includes(id) || (!config.isProd && id === 1);

const page = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "admin.html"), "utf8");

// one-time login codes, kept in memory for 5 minutes
type Login = { created: number; userId?: number; denied?: boolean };
const logins = new Map<string, Login>();
const CODE_TTL = 5 * 60 * 1000;
const SESSION_TTL = 7 * 24 * 60 * 60 * 1000;
const COOKIE = "forma_admin";

const secret = () => crypto.createHash("sha256").update(`forma-admin:${config.botToken || "dev"}`).digest();
const sign = (s: string) => crypto.createHmac("sha256", secret()).update(s).digest("hex");

function sessionFor(userId: number) {
  const body = `${userId}.${Date.now() + SESSION_TTL}`;
  return `${body}.${sign(body)}`;
}
function userFrom(req: express.Request): number | null {
  const raw = (req.header("cookie") ?? "").split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  if (!raw) return null;
  const [id, exp, mac] = decodeURIComponent(raw).split(".");
  const want = sign(`${id}.${exp}`);
  if (!mac || mac.length !== want.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(want))) return null;
  if (Number(exp) < Date.now()) return null;
  return isAdmin(Number(id)) ? Number(id) : null; // removed from ADMIN_IDS = logged out
}
function setCookie(res: express.Response, value: string, maxAge: number) {
  res.setHeader("Set-Cookie", `${COOKIE}=${encodeURIComponent(value)}; Path=/admin; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(maxAge / 1000)}${config.isProd ? "; Secure" : ""}`);
}

// Called by the bot when someone sends /start login_<code>.
export function approveLogin(code: string, user: { id: number }): "ok" | "denied" | "expired" {
  const l = logins.get(code);
  if (!l || Date.now() - l.created > CODE_TTL) return "expired";
  if (!isAdmin(user.id)) {
    l.denied = true;
    return "denied";
  }
  l.userId = user.id;
  return "ok";
}

export const adminRouter = express.Router();

adminRouter.get("/", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.type("html").send(page);
});

adminRouter.get("/me", (req, res) => {
  const id = userFrom(req);
  if (!id) return res.status(401).json({ error: "Log in with Telegram." });
  const u = store.user(id);
  res.json({ id, name: u?.name ?? "Admin", username: u?.username });
});

adminRouter.post("/login", (_req, res) => {
  for (const [c, l] of logins) if (Date.now() - l.created > CODE_TTL) logins.delete(c);
  const code = crypto.randomBytes(12).toString("hex");
  logins.set(code, { created: Date.now() });
  const name = botUsername();
  res.json({ code, link: name ? `https://t.me/${name}?start=login_${code}` : null, dev: !bot });
});

adminRouter.get("/login/:code", (req, res) => {
  const l = logins.get(req.params.code);
  if (!l || Date.now() - l.created > CODE_TTL) return res.json({ status: "expired" });
  // Local development has no bot to send the code to: approve as the test user.
  if (!bot && !config.isProd) l.userId = 1;
  if (l.denied) return res.json({ status: "denied" });
  if (!l.userId) return res.json({ status: "waiting" });
  logins.delete(req.params.code);
  setCookie(res, sessionFor(l.userId), SESSION_TTL);
  res.json({ status: "ok" });
});

adminRouter.post("/logout", (_req, res) => {
  setCookie(res, "", 0);
  res.json({ ok: true });
});

adminRouter.get("/stats", (req, res) => {
  if (!userFrom(req)) return res.status(401).json({ error: "Log in with Telegram." });
  res.setHeader("Cache-Control", "no-store");
  res.json(store.adminStats());
});
