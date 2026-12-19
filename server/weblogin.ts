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

// The owner's own login for /admin: a username and password kept only in the
// server's settings (ADMIN_USERNAME, ADMIN_PASSWORD), never in the code.
// Changing either one logs every open admin session out.
const MIN_PASSWORD = 12;
const ownerKey = (): string | null => {
  const u = process.env.ADMIN_USERNAME ?? "", p = process.env.ADMIN_PASSWORD ?? "";
  if (!u || p.length < MIN_PASSWORD) return null;
  return crypto.createHash("sha256").update(`${u}\n${p}`).digest("hex").slice(0, 16);
};
const same = (a: string, b: string) => {
  const x = crypto.createHash("sha256").update(a).digest(), y = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(x, y);
};
// Wrong guesses: 5 per address and 30 in total per 15 minutes, then the door stays shut until the window passes.
const WINDOW = 15 * 60 * 1000;
const fails = new Map<string, number[]>();
const recent = (key: string) => (fails.get(key) ?? []).filter((t) => Date.now() - t < WINDOW);
const lockedOut = (ip: string) => recent(ip).length >= 5 || recent("*").length >= 30;
const failed = (ip: string) => {
  fails.set(ip, [...recent(ip), Date.now()]);
  fails.set("*", [...recent("*"), Date.now()]);
};
export const OWNER_ID = -1; // the password login, as opposed to a Telegram account

// Adds the login routes for one page to its router and returns a guard for its data routes.
// "password": only the owner's username and password open it (/admin).
// "telegram": allowed Telegram accounts log in through the bot (/shop).
export function webLogin(router: express.Router, role: Role, page: string, how: "password" | "telegram" = "telegram") {
  const cookie = `forma_${role}`;
  const userFrom = (req: express.Request): number | null => {
    const raw = (req.header("cookie") ?? "").split(/;\s*/).find((c) => c.startsWith(`${cookie}=`))?.slice(cookie.length + 1);
    if (!raw) return null;
    const [r, id, exp, mac] = decodeURIComponent(raw).split(".");
    const want = sign(`${r}.${id}.${exp}`);
    if (r !== role || !mac || mac.length !== want.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(want))) return null;
    if (Number(exp) < Date.now()) return null;
    if (how === "password") {
      const key = ownerKey();
      return key && id === `owner-${key}` ? OWNER_ID : null;
    }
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
    if (id === OWNER_ID) return res.json({ id, name: process.env.ADMIN_USERNAME ?? "Admin" });
    const u = store.user(id);
    res.json({ id, name: u?.name ?? "Forma", username: u?.username });
  });
  if (how === "password") {
    router.post("/login/password", (req, res) => {
      res.setHeader("Cache-Control", "no-store");
      const ip = req.ip ?? "?";
      if (lockedOut(ip)) return res.status(429).json({ error: "Too many wrong tries. Wait 15 minutes and try again." });
      const key = ownerKey();
      if (!key) return res.status(503).json({ error: "The admin login isn't set up on the server yet." });
      const u = String(req.body?.username ?? ""), p = String(req.body?.password ?? "");
      const ok = same(u, process.env.ADMIN_USERNAME ?? "") && same(p, process.env.ADMIN_PASSWORD ?? "");
      if (!ok) {
        failed(ip);
        return res.status(401).json({ error: "Wrong username or password." });
      }
      const body = `${role}.owner-${key}.${Date.now() + SESSION_TTL}`;
      setCookie(res, `${body}.${sign(body)}`, SESSION_TTL);
      res.json({ ok: true });
    });
  }
  if (how === "telegram") router.post("/login", (_req, res) => {
    for (const [c, l] of logins) if (Date.now() - l.created > CODE_TTL) logins.delete(c);
    const code = crypto.randomBytes(12).toString("hex");
    logins.set(code, { role, created: Date.now() });
    const name = botUsername();
    res.json({ code, link: name ? `https://t.me/${name}?start=login_${code}` : null, dev: !bot });
  });
  if (how === "telegram") router.get("/login/:code", (req, res) => {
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
