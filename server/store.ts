import fs from "node:fs";
import path from "node:path";
import { config } from "./config.ts";
import type { Design, Order } from "../shared/types.ts";

interface Data {
  designs: Design[];
  orders: Order[];
  users: Record<string, { id: number; name: string; username?: string; firstSeen: number; lang?: string }>;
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
    const known = data.users[u.id];
    if (!known) {
      data.users[u.id] = { id: u.id, name: u.first_name ?? "Friend", username: u.username, firstSeen: Date.now(), lang: l };
      save();
    } else if (l && known.lang !== l) {
      known.lang = l;
      save();
    }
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
