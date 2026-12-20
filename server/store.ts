import fs from "node:fs";
import crypto from "node:crypto";
import path from "node:path";
import { config } from "./config.ts";
import type { Allowance, Chat, ChatItem, Design, Order, PlanPurchase } from "../shared/types.ts";

export interface User {
  id: number;
  name: string;
  username?: string;
  firstSeen: number;
  lastSeen?: number;
  opens?: number; // times the Mini App was opened
  lang?: string;
  gens?: number; // free designs left (free tries plus order bonuses); config.plan.free when missing
  planUntil?: number; // Forma Plus is on until this time
  planLeft?: number; // designs left on Forma Plus
}

interface Data {
  designs: Design[];
  orders: Order[];
  users: Record<string, User>;
  plans: PlanPurchase[];
  given?: string[]; // "<set>:<user id>" for design sets already copied to someone's My designs
  saved?: Record<string, string[]>; // user id -> design ids they saved, newest first
  chats?: Record<string, Chat[]>; // user id -> their design chats, newest first
  seq: number;
  freeTopUp?: number; // the free-design allowance existing users were last topped up to
}

const file = path.join(config.dataDir, "forma.json");
let data: Data = { designs: [], orders: [], users: {}, plans: [], seq: 41 };

try {
  data = { ...data, ...JSON.parse(fs.readFileSync(file, "utf8")) };
} catch {
  // first run: start empty
}

// When the free allowance goes up (3 → 10), people who already started get the
// difference too, once. New people simply start with the new number.
{
  const was = data.freeTopUp ?? 3;
  if (config.plan.free > was) {
    for (const u of Object.values(data.users)) if (u.gens !== undefined) u.gens += config.plan.free - was;
    data.freeTopUp = config.plan.free;
    fs.mkdirSync(config.dataDir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data));
  }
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

const DAY = 86400000;
const planOn = (u: User) => (u.planUntil ?? 0) > Date.now();
function allowanceOf(u: User | undefined): Allowance {
  const free = u?.gens ?? config.plan.free;
  const plan = u && planOn(u) ? { until: u.planUntil!, left: u.planLeft ?? 0 } : null;
  return { left: free + (plan?.left ?? 0), free, plan };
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
        plansActive: users.filter(planOn).length,
        plansSold: data.plans.filter((p) => p.status === "paid").length,
        planRevenue: data.plans.filter((p) => p.status === "paid").reduce((s, p) => s + p.amount, 0),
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
  user(id: number) {
    return data.users[id];
  },
  userLang(id: number) {
    return data.users[id]?.lang;
  },
  allowance(id: number) {
    return allowanceOf(data.users[id]);
  },
  // Takes one design from Forma Plus first, then from the free ones.
  // Returns where it came from (to give it back if designing fails), or null when none are left.
  spendDesign(id: number): "plan" | "free" | null {
    const u = data.users[id];
    if (!u) return null;
    let from: "plan" | "free";
    if (planOn(u) && (u.planLeft ?? 0) > 0) (u.planLeft = u.planLeft! - 1), (from = "plan");
    else if ((u.gens ?? config.plan.free) > 0) (u.gens = (u.gens ?? config.plan.free) - 1), (from = "free");
    else return null;
    save();
    return from;
  },
  refundDesign(id: number, from: "plan" | "free") {
    const u = data.users[id];
    if (!u) return;
    if (from === "plan") u.planLeft = (u.planLeft ?? 0) + 1;
    else u.gens = (u.gens ?? config.plan.free) + 1;
    save();
  },
  addPlanPurchase(userId: number) {
    const p: PlanPurchase = { id: `P-${crypto.randomUUID().slice(0, 8)}`, userId, amount: config.plan.price, status: "awaiting_payment", createdAt: Date.now() };
    data.plans.unshift(p);
    save();
    return p;
  },
  getPlanPurchase(id: string) {
    return data.plans.find((p) => p.id === id);
  },
  // Marks a Forma Plus payment as paid and switches the plan on (or adds 30 days and 50 designs to one that is on).
  // Returns false if it was already paid, so a repeated payment message does nothing.
  activatePlan(id: string) {
    const p = data.plans.find((x) => x.id === id);
    if (!p || p.status === "paid") return false;
    const u = data.users[p.userId];
    if (!u) return false;
    const on = planOn(u);
    p.status = "paid";
    p.paidAt = Date.now();
    u.planUntil = (on ? u.planUntil! : Date.now()) + config.plan.days * DAY;
    u.planLeft = (on ? u.planLeft ?? 0 : 0) + config.plan.designs;
    save();
    return true;
  },
  // Copies a set of ready-made designs into someone's My designs, once per person:
  // a restart never adds them again, and a design they delete stays deleted.
  giveDesigns(userId: number, set: string, designs: Design[]) {
    const mark = `${set}:${userId}`;
    data.given ??= [];
    if (data.given.includes(mark)) return 0;
    const now = Date.now();
    const copies = designs.map((d, i) => ({ ...d, id: `${d.id.replace(/^cat-/, "")}-${userId}`, userId, author: "Forma", createdAt: now - i }));
    data.designs.unshift(...copies.filter((c) => !data.designs.some((x) => x.id === c.id)));
    data.given.push(mark);
    save();
    return copies.length;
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
    // On the feed: designs their makers published, plus ordered ones unless the maker took
    // them off. Uploaded photos only when the owner published them. Newest first.
    return data.designs
      .filter((d) => d.published === true || (d.published !== false && ordered.has(d.id) && !d.variants.some((v) => v.own)))
      .sort((a, b) => (b.publishedAt ?? b.createdAt) - (a.publishedAt ?? a.createdAt))
      .slice(0, limit);
  },
  // Painted designs made before backgrounds were cut out, oldest first.
  needsCutout() {
    return data.designs.flatMap((d) => d.variants.filter((v) => v.image?.startsWith("/art/") && !v.cutout && !v.own).map((v) => ({ d, v })));
  },
  markCutout(designId: string, key: string) {
    const v = data.designs.find((x) => x.id === designId)?.variants.find((x) => x.key === key);
    if (v) (v.cutout = true), save();
  },
  // Only the design's maker can put it on the feed or take it off.
  setPublished(id: string, userId: number, on: boolean) {
    const d = data.designs.find((x) => x.id === id);
    if (!d || d.userId !== userId) return null;
    d.published = on;
    if (on) d.publishedAt = Date.now();
    save();
    return d;
  },
  designsBy(userId: number) {
    return data.designs.filter((d) => d.userId === userId);
  },
  // Saved designs: any design (theirs, the feed's or the catalog's), by id.
  savedIds(userId: number) {
    return data.saved?.[userId] ?? [];
  },
  setSaved(userId: number, designId: string, on: boolean) {
    data.saved ??= {};
    const now = (data.saved[userId] ?? []).filter((x) => x !== designId);
    data.saved[userId] = on ? [designId, ...now].slice(0, 500) : now;
    save();
    return data.saved[userId];
  },
  // Design chats.
  chats(userId: number) {
    return data.chats?.[userId] ?? [];
  },
  addChatItems(userId: number, chatId: string | null, items: ChatItem[]) {
    data.chats ??= {};
    const list = (data.chats[userId] ??= []);
    let c = chatId ? list.find((x) => x.id === chatId) : undefined;
    if (!c) {
      const first = items.find((i) => i.role === "user");
      c = { id: crypto.randomUUID().slice(0, 12), title: first && first.role === "user" ? first.text.slice(0, 80) : "Chat", items: [], updatedAt: Date.now() };
      list.unshift(c);
    }
    c.items.push(...items);
    c.items = c.items.slice(-200);
    c.updatedAt = Date.now();
    // newest chat first, at most 50 kept
    data.chats[userId] = [c, ...list.filter((x) => x !== c)].slice(0, 50);
    save();
    return c;
  },
  deleteChat(userId: number, chatId: string) {
    if (!data.chats?.[userId]) return;
    data.chats[userId] = data.chats[userId].filter((c) => c.id !== chatId);
    save();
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
  // Paid orders for the print shop, newest first.
  shopOrders() {
    return data.orders.filter((o) => o.status !== "awaiting_payment" && o.status !== "cancelled");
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
    // A paid order earns a few more free designs.
    if (patch.status === "paid" && o.status === "awaiting_payment") {
      const u = data.users[o.userId];
      if (u) u.gens = (u.gens ?? config.plan.free) + config.plan.orderBonus;
    }
    Object.assign(o, patch);
    save();
    return o;
  },
};
