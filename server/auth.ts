import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { config } from "./config.ts";
import { store } from "./store.ts";

export interface TgUser {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}

// Checks Telegram Mini App initData as described in Telegram's docs:
// secret = HMAC_SHA256(key "WebAppData", bot token); hash = HMAC_SHA256(secret, data_check_string)
export function verifyInitData(initData: string, botToken: string, maxAgeSec = 86400): TgUser | null {
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return null;
  params.delete("hash");
  const check = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  const expected = crypto.createHmac("sha256", secret).update(check).digest("hex");
  if (expected.length !== hash.length || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(hash))) return null;
  const authDate = Number(params.get("auth_date") ?? 0);
  if (!authDate || Date.now() / 1000 - authDate > maxAgeSec) return null;
  try {
    return JSON.parse(params.get("user") ?? "null");
  } catch {
    return null;
  }
}

declare module "express-serve-static-core" {
  interface Request {
    user?: TgUser;
  }
}

export function requireUser(req: Request, res: Response, next: NextFunction) {
  const initData = req.header("x-telegram-init-data") ?? "";
  let user: TgUser | null = null;
  if (initData && config.botToken) user = verifyInitData(initData, config.botToken);
  // Local development outside Telegram: a fixed test user, never in production.
  if (!user && !config.isProd && !initData) user = { id: 1, first_name: "Dev", username: "dev" };
  if (!user) return res.status(401).json({ error: "Open Forma from Telegram." });
  // The app sends the language the person picked; fall back to Telegram's.
  store.touchUser(user, req.header("x-forma-lang") || undefined);
  req.user = user;
  next();
}
