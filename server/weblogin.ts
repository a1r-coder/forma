// Logging in to Forma's web pages (/admin, /shop) with Telegram.
// The page asks for a one-time code and shows a link that opens the bot with
// /start login_<code>. When an allowed account sends it, the page gets a signed
// cookie. The bot only says whether it worked; no data goes through Telegram.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { config } from "./config.ts";
import { store } from "./store.ts";
import { bot, botUsername } from "./bot.ts";

export type Role = "admin" | "shop";

const dev = (id: number) => !config.isProd && id === 1; // local test user
export const isAdmin = (id: number) => config.adminIds.includes(id) || dev(id);
// Print shop staff (SHOP_IDS); admins can open the shop page too.
export const canOpen = (role: Role, id: number) => (role === "admin" ? isAdmin(id) : isAdmin(id) || config.shopIds.includes(id));

export const readPage = (file: string) => fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), file), "utf8");

type Login = { role: Role; created: number; userId?: number; denied?: boolean };
const logins = new Map<string, Login>();
const CODE_TTL = 5 * 60 * 1000;
const SESSION_TTL = 7 * 24 * 60 * 60 * 1000;

const secret = () => crypto.createHash("sha256").update(`forma-web:${config.botToken || "dev"}`).digest();
const sign = (s: string) => crypto.createHmac("sha256", secret()).update(s).digest("hex");

// Called by the bot when someone sends /start login_<code>.
export function approveLogin(code: string, user: { id: number }): { result: "ok" | "denied" | "expired"; role?: Role } {
  const l = logins.get(code);
  if (!l || Date.now() - l.created > CODE_TTL) return { result: "expired" };
  if (!canOpen(l.role, user.id)) {
    l.denied = true;
    return { result: "denied", role: l.role };
  }
  l.userId = user.id;
  return { result: "ok", role: l.role };
}

// Adds the login routes for one page to its router and returns a guard for its data routes.
export function webLogin(router: express.Router, role: Role, page: string) {
  const cookie = `forma_${role}`;
  const userFrom = (req: express.Request): number | null => {
    const raw = (req.header("cookie") ?? "").split(/;\s*/).find((c) => c.startsWith(`${cookie}=`))?.slice(cookie.length + 1);
    if (!raw) return null;
    const [r, id, exp, mac] = decodeURIComponent(raw).split(".");
    const want = sign(`${r}.${id}.${exp}`);
    if (r !== role || !mac || mac.length !== want.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(want))) return null;
    if (Number(exp) < Date.now()) return null;
    return canOpen(role, Number(id)) ? Number(id) : null; // taken off the list = logged out
  };
  const setCookie = (res: express.Response, value: string, maxAge: number) =>
    res.setHeader("Set-Cookie", `${cookie}=${encodeURIComponent(value)}; Path=/${role}; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(maxAge / 1000)}${config.isProd ? "; Secure" : ""}`);

  router.get("/", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.type("html").send(page);
  });
  router.get("/me", (req, res) => {
    const id = userFrom(req);
    if (!id) return res.status(401).json({ error: "Log in with Telegram." });
    const u = store.user(id);
    res.json({ id, name: u?.name ?? "Forma", username: u?.username });
  });
  router.post("/login", (_req, res) => {
    for (const [c, l] of logins) if (Date.now() - l.created > CODE_TTL) logins.delete(c);
    const code = crypto.randomBytes(12).toString("hex");
    logins.set(code, { role, created: Date.now() });
    const name = botUsername();
    res.json({ code, link: name ? `https://t.me/${name}?start=login_${code}` : null, dev: !bot });
  });
  router.get("/login/:code", (req, res) => {
    const l = logins.get(req.params.code);
    if (!l || l.role !== role || Date.now() - l.created > CODE_TTL) return res.json({ status: "expired" });
    if (!bot && !config.isProd) l.userId = 1; // no bot locally: approve as the test user
    if (l.denied) return res.json({ status: "denied" });
    if (!l.userId) return res.json({ status: "waiting" });
    logins.delete(req.params.code);
    const body = `${role}.${l.userId}.${Date.now() + SESSION_TTL}`;
    setCookie(res, `${body}.${sign(body)}`, SESSION_TTL);
    res.json({ status: "ok" });
  });
  router.post("/logout", (_req, res) => {
    setCookie(res, "", 0);
    res.json({ ok: true });
  });

  const guard: express.RequestHandler = (req, res, next) => {
    const id = userFrom(req);
    if (!id) return res.status(401).json({ error: "Log in with Telegram." });
    res.locals.staffId = id;
    res.setHeader("Cache-Control", "no-store");
    next();
  };
  return guard;
}
