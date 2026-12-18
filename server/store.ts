import fs from "node:fs";
import path from "node:path";
import { config } from "./config.ts";
import type { Design, Order } from "../shared/types.ts";

export interface User {
  id: number;
  name: string;
  username?: string;
  firstSeen: number;
  lastSeen?: number;
  opens?: number; // times the Mini App was opened
  lang?: string;
}

interface Data {
  designs: Design[];
  orders: Order[];
  users: Record<string, User>;
  seq: number;
}

const file = path.join(config.dataDir, "forma.json");
let data: Data = { designs: [], orders: [], users: {}, seq: 41 };

try {
  data = { ...data, ...JSON.parse(fs.readFileSync(file, "utf8")) };
} catch {
  // first run: start empty
}

let timer: NodeJS.Timeout | null = null;
function flush() {
  fs.mkdirSync(config.dataDir, { recursive: true });
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file);
}
// write any pending change before the process exits
process.on("exit", () => timer && flush());
function save() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    flush();
  }, 200);
}

export const store = {
  touchUser(u: { id: number; first_name?: string; username?: string; language_code?: string }, lang?: string) {
    const l = lang ?? u.language_code;
    const now = Date.now();
    const known = data.users[u.id];
    if (!known) {
      data.users[u.id] = { id: u.id, name: u.first_name ?? "Friend", username: u.username, firstSeen: now, lastSeen: now, opens: 0, lang: l };
      save();
      return true; // new user
    }
    if (l) known.lang = l;
    if (u.first_name) known.name = u.first_name;
    if (u.username) known.username = u.username;
    known.lastSeen = now;
    save();
    return false;
  },
  // Called once each time the Mini App opens inside Telegram.
  opened(id: number) {
    const u = data.users[id];
    if (!u) return;
    u.opens = (u.opens ?? 0) + 1;
    save();
  },
  // Everything the admin panel shows, worked out from the saved data.
  adminStats() {
    const DAY = 86400000;
    const now = Date.now();
    const users = Object.values(data.users);
    const paid = data.orders.filter((o) => o.status !== "awaiting_payment" && o.status !== "cancelled");
    const revenue = paid.reduce((s, o) => s + o.amount, 0);
    // Days are counted in Tashkent time, as "2026-12-18".
    const dayOf = (t: number) => new Date(t).toLocaleDateString("en-CA", { timeZone: "Asia/Tashkent" });
    const daily = Array.from({ length: 14 }, (_, i) => {
      const day = dayOf(now - (13 - i) * DAY);
      const inDay = (t: number) => dayOf(t) === day;
      const dayPaid = paid.filter((o) => inDay(o.history.find((h) => h.status === "paid")?.at ?? o.createdAt));
      return {
        day,
        users: users.filter((u) => inDay(u.firstSeen)).length,
        designs: data.designs.filter((d) => inDay(d.createdAt)).length,
        orders: dayPaid.length,
        revenue: dayPaid.reduce((s, o) => s + o.amount, 0),
      };
    });
    const count = <T,>(xs: T[], key: (x: T) => string) => xs.reduce<Record<string, number>>((m, x) => ((m[key(x)] = (m[key(x)] ?? 0) + 1), m), {});
    const designers = new Set(data.designs.map((d) => d.userId));
    const buyers = new Set(paid.map((o) => o.userId));
    const names = (id: number) => data.users[id]?.username ? `@${data.users[id].username}` : data.users[id]?.name ?? "—";
    return {
      totals: {
        users: users.length,
        newUsers7d: users.filter((u) => u.firstSeen > now - 7 * DAY).length,
        active24h: users.filter((u) => (u.lastSeen ?? u.firstSeen) > now - DAY).length,
        active7d: users.filter((u) => (u.lastSeen ?? u.firstSeen) > now - 7 * DAY).length,
        opens: users.reduce((s, u) => s + (u.opens ?? 0), 0),
        designs: data.designs.length,
        designs24h: data.designs.filter((d) => d.createdAt > now - DAY).length,
        orders: data.orders.length,
        paidOrders: paid.length,
        revenue,
        avgOrder: paid.length ? Math.round(revenue / paid.length) : 0,
      },
      funnel: { users: users.length, designers: designers.size, buyers: buyers.size },
      daily,
      byStatus: count(data.orders, (o) => o.status),
      byProduct: count(paid, (o) => o.product),
      langs: count(users, (u) => (u.lang ?? "?").slice(0, 2)),
      recentUsers: [...users].sort((a, b) => b.firstSeen - a.firstSeen).slice(0, 8).map((u) => ({ id: u.id, name: u.name, username: u.username, lang: u.lang, firstSeen: u.firstSeen, lastSeen: u.lastSeen, opens: u.opens ?? 0 })),
      recentDesigns: data.designs.slice(0, 8).map((d) => ({ id: d.id, prompt: d.prompt, product: d.product, by: names(d.userId), createdAt: d.createdAt })),
      recentOrders: data.orders.slice(0, 8).map((o) => ({ id: o.id, status: o.status, amount: o.amount, product: o.product, size: o.size, qty: o.qty, by: names(o.userId), createdAt: o.createdAt })),
    };
  },
  userLang(id: number) {
    return data.users[id]?.lang;
  },
  addDesign(d: Design) {
    data.designs.unshift(d);
    save();
  },
  getDesign(id: string) {
    return data.designs.find((d) => d.id === id);
  },
  updateDesign(id: string, patch: Partial<Design>) {
    const d = data.designs.find((x) => x.id === id);
    if (d) Object.assign(d, patch), save();
    return d;
  },
  // Only designs someone has actually paid for show up in the community feed.
  feed(limit = 40) {
    const ordered = new Set(
      data.orders.filter((o) => o.status !== "awaiting_payment" && o.status !== "cancelled").map((o) => o.designId),
    );
    return data.designs.filter((d) => ordered.has(d.id)).slice(0, limit);
  },
  designsBy(userId: number) {
    return data.designs.filter((d) => d.userId === userId);
  },
  nextOrderId() {
    data.seq += 1;
    save();
    return `F-${String(data.seq).padStart(4, "0")}`;
  },
  addOrder(o: Order) {
    data.orders.unshift(o);
    save();
  },
  getOrder(id: string) {
    return data.orders.find((o) => o.id === id);
  },
  ordersBy(userId: number) {
    return data.orders.filter((o) => o.userId === userId);
  },
  updateOrder(id: string, patch: Partial<Order>) {
    const o = data.orders.find((x) => x.id === id);
    if (!o) return undefined;
    if (patch.status && patch.status !== o.status) o.history.push({ status: patch.status, at: Date.now() });
    Object.assign(o, patch);
    save();
    return o;
  },
  stats() {
    const paid = data.orders.filter((o) => o.status !== "awaiting_payment" && o.status !== "cancelled");
    return {
      users: Object.keys(data.users).length,
      designs: data.designs.length,
      paidOrders: paid.length,
      revenue: paid.reduce((s, o) => s + o.amount, 0),
    };
  },
};
