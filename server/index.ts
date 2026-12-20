import express from "express";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import { z } from "zod";
import { planOpen, config, demoPayments, orderRequests } from "./config.ts";
import { store } from "./store.ts";
import { requireUser } from "./auth.ts";
import { generateDesigns, improvePrompt, askQuestion, DesignError, claudeWorks, checkClaude } from "./ai.ts";
import { adminRouter } from "./admin.ts";
import { shopRouter } from "./shop.ts";
import { makePrintReady } from "./printready.ts";
import { ART_DIR, checkPainting, saveUpload, UploadError } from "./paint.ts";
import { setupBot, sendToShop, sendRequest, createInvoiceLink, createPlanInvoiceLink, planActivated, botUsername, stopBot } from "./bot.ts";
import { BASICS, READY, PAINTED, catalogDesign } from "./catalog.ts";
import { clampPrint } from "../shared/spots.ts";
import { SIZES, type Design, type Order } from "../shared/types.ts";

const app = express();
// Railway sits in front as a proxy: trust it for the visitor's real address (used to slow down password guessing).
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  if (config.isProd) res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  // The staff pages are never shown inside another site. (The Mini App must stay frameable: Telegram Web embeds it.)
  if (req.path.startsWith("/admin") || req.path.startsWith("/shop")) {
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
  }
  next();
});
app.use(express.json({ limit: "64kb" }));

const api = express.Router();

// Public and read-only: anyone with the link can browse (judges, people opening it in a browser).
api.get("/feed", (_req, res) => {
  res.json({ basics: BASICS, community: store.feed().map(publicDesign), designs: READY });
});
api.get("/public/config", (_req, res) => {
  res.json({ prices: config.prices, plan: config.plan, bot: botUsername() });
});

api.get("/search", (req, res) => {
  const q = String(req.query.q ?? "").trim().toLowerCase().slice(0, 80);
  if (!q) return res.json([]);
  const words = q.split(/\s+/).filter(Boolean);
  const pool = [...BASICS, ...READY, ...store.feed(200).map(publicDesign)];
  const hay = (d: (typeof pool)[number]) =>
    [d.prompt, d.product === "hoodie" ? "hoodie hoodies" : "tee tees t-shirt shirt", d.brief.motif, d.brief.palette, ...d.variants.map((v) => `${v.name} ${v.description}`)]
      .join(" ")
      .toLowerCase();
  res.json(pool.filter((d) => words.every((w) => hay(d).includes(w))).slice(0, 40));
});

api.use(requireUser);

api.get("/me", (req, res) => {
  res.json({ user: req.user, prices: config.prices, plan: { ...config.plan, open: planOpen() }, allowance: store.allowance(req.user!.id), demoPayments: demoPayments(), improve: claudeWorks() });
});

// The Mini App calls this once when it opens: the Telegram user is registered
// (requireUser already saved them) and the visit is counted.
api.post("/hello", (req, res) => {
  store.opened(req.user!.id);
  res.json({ ok: true });
});


// simple per-user limit so one person can't burn the AI budget
const recent = new Map<number, number[]>();
function allowGenerate(userId: number) {
  const now = Date.now();
  const list = (recent.get(userId) ?? []).filter((t) => now - t < 60 * 60 * 1000);
  if (list.length >= 15) return false;
  list.push(now);
  recent.set(userId, list);
  return true;
}

const CreateDesign = z.object({
  prompt: z.string().trim().min(3).max(400),
  product: z.enum(["tee", "hoodie"]),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  placement: z.enum(["chest", "sleeves", "hem"]).optional(),
  style: z.enum(["vector", "painted"]).optional(),
  direction: z.string().trim().max(2000).optional(), // the answers to the designer's questions
});
// Designs being made right now, so Stop can cancel them: "<user id>:<run id>".
const running = new Map<string, AbortController>();
// How each recent run ended, so the app can pick up a finished design after its
// connection dropped (phone locked, Telegram in the background) instead of losing it.
type RunOutcome = { status: "done"; design: Design } | { status: "error"; error: string; code?: string };
const results = new Map<string, RunOutcome & { at: number }>();
const remember = (run: string, r: RunOutcome) => {
  const now = Date.now();
  for (const [k, v] of results) if (now - v.at > 30 * 60 * 1000) results.delete(k);
  results.set(run, { ...r, at: now });
};

api.post("/designs", async (req, res) => {
  const body = CreateDesign.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "Describe your idea in a few words." });
  if (!allowGenerate(req.user!.id)) return res.status(429).json({ error: "You've made a lot of designs this hour. Try again a bit later." });
  const from = store.spendDesign(req.user!.id);
  if (!from) return res.status(402).json({ error: "You've used your free designs.", code: "limit", allowance: store.allowance(req.user!.id) });
  // Only Stop (/designs/stop) cancels. A dropped connection doesn't: painting takes
  // about a minute, phones lock and go to the background, and the app picks the
  // finished design up afterwards from /designs/run/:id.
  const stop = new AbortController();
  const run = `${req.user!.id}:${String(req.get("x-run-id") ?? crypto.randomUUID()).slice(0, 40)}`;
  running.set(run, stop);
  try {
    const out = await generateDesigns(body.data.prompt, body.data.product, { color: body.data.color, placement: body.data.placement, style: body.data.style, direction: body.data.direction }, store.userLang(req.user!.id), stop.signal);
    if (stop.signal.aborted) throw new Error("stopped");
    const design: Design = {
      id: crypto.randomUUID().slice(0, 8),
      userId: req.user!.id,
      author: req.user!.first_name ?? "Someone",
      prompt: body.data.prompt,
      product: body.data.product,
      brief: out.brief,
      variants: out.variants,
      createdAt: Date.now(),
    };
    store.addDesign(design);
    remember(run, { status: "done", design });
    if (!res.writableEnded) res.json(design);
  } catch (e) {
    // Nothing was made, so the design is given back.
    store.refundDesign(req.user!.id, from);
    const out = stop.signal.aborted
      ? { http: 499, error: "Stopped.", code: "stopped" }
      : e instanceof DesignError
        ? { http: 422, error: e.message }
        : (console.error("generate", e), { http: 502, error: "Designing failed. Please try again." });
    remember(run, { status: "error", error: out.error, ...(out.code ? { code: out.code } : {}) });
    if (!res.headersSent) res.status(out.http).json({ error: out.error, ...(out.code ? { code: out.code } : {}) });
  } finally {
    running.delete(run);
  }
});

// "Use my own picture": the person uploads a PNG or JPG and it becomes a design
// they can place and order. Free (no AI is used), but limited per hour.
const uploads = new Map<number, number[]>();
api.post("/designs/upload", express.raw({ type: ["image/png", "image/jpeg", "image/webp"], limit: "15mb" }), async (req, res) => {
  const product = req.query.product === "tee" ? "tee" : req.query.product === "hoodie" ? "hoodie" : null;
  const color = /^#[0-9A-Fa-f]{6}$/.test(String(req.query.color ?? "")) ? String(req.query.color) : "#F5F5F2";
  if (!product || !Buffer.isBuffer(req.body) || req.body.length === 0) return res.status(400).json({ error: "Choose a PNG or JPG picture." });
  const now = Date.now();
  const list = (uploads.get(req.user!.id) ?? []).filter((t) => now - t < 3600_000);
  if (list.length >= 20) return res.status(429).json({ error: "You've uploaded a lot of pictures this hour. Try again a bit later." });
  uploads.set(req.user!.id, [...list, now]);
  try {
    const up = await saveUpload(req.body);
    const design: Design = {
      id: crypto.randomUUID().slice(0, 8),
      userId: req.user!.id,
      author: req.user!.first_name ?? "Someone",
      prompt: "My own picture",
      product,
      brief: { palette: "Your colours", motif: "Your picture", print: "Full-colour print" },
      variants: [{ key: "A", name: "Your picture", description: "Place it where you like, then order.", garmentColor: color, inkColors: [], svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600"></svg>', image: up.image, placement: "chest", own: true }],
      createdAt: now,
    };
    store.addDesign(design);
    res.json(design);
  } catch (e) {
    if (e instanceof UploadError) return res.status(422).json({ error: e.message });
    console.error("upload", e);
    res.status(500).json({ error: "Couldn't upload that picture. Please try again." });
  }
});

// A picture over 15 MB, or a body that isn't one, gets a plain message instead of an HTML error page.
api.use("/designs/upload", (err: { type?: string }, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err?.type === "entity.too.large") return res.status(413).json({ error: "This picture is too big. Use one under 15 MB." });
  next(err);
});

// Before painting: the designer interviews the person, one question at a time, with
// three answers to tap. Free (nothing is painted), limited per hour.
const asking = new Map<number, number[]>();
const Ask = z.object({
  prompt: z.string().trim().min(3).max(400),
  product: z.enum(["tee", "hoodie"]),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  // the interview so far: each question and the customer's answer
  answers: z.array(z.object({ q: z.string().max(300), a: z.string().max(300) })).max(8).optional(),
});
api.post("/designs/ask", async (req, res) => {
  const body = Ask.safeParse(req.body);
  if (!body.success) return res.json({ ask: false, question: "", options: [] });
  const now = Date.now();
  const list = (asking.get(req.user!.id) ?? []).filter((t) => now - t < 3600_000);
  if (list.length >= 40) return res.json({ ask: false, question: "", options: [] });
  asking.set(req.user!.id, [...list, now]);
  const stop = new AbortController();
  res.on("close", () => !res.writableFinished && stop.abort());
  try {
    res.json(await askQuestion(body.data.prompt, body.data.product, body.data.color, store.userLang(req.user!.id), stop.signal, body.data.answers ?? []));
  } catch {
    if (!res.headersSent) res.json({ ask: false, question: "", options: [] });
  }
});

// A run's outcome, for an app whose connection dropped while the design was being made.
api.get("/designs/run/:id", (req, res) => {
  const run = `${req.user!.id}:${String(req.params.id).slice(0, 40)}`;
  const r = results.get(run);
  if (r) return res.json(r.status === "done" ? { status: "done", design: r.design } : { status: "error", error: r.error, code: r.code });
  res.json({ status: running.has(run) ? "working" : "unknown" });
});

api.post("/designs/stop", (req, res) => {
  const run = `${req.user!.id}:${String(req.body?.runId ?? "").slice(0, 40)}`;
  running.get(run)?.abort();
  res.json({ ok: true });
});

// "Improve my prompt": Claude rewrites a rough idea into a clearer, more visual one,
// in the same language. Free (it is not a design), but limited per hour.
const improving = new Map<number, number[]>();
const Improve = z.object({ prompt: z.string().trim().min(3).max(400), product: z.enum(["tee", "hoodie"]), style: z.enum(["vector", "painted"]).optional() });
api.post("/prompt/improve", async (req, res) => {
  const body = Improve.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "Write your idea first" });
  const now = Date.now();
  const list = (improving.get(req.user!.id) ?? []).filter((t) => now - t < 3600_000);
  if (list.length >= 30) return res.status(429).json({ error: "You've improved a lot of prompts this hour. Try again a bit later." });
  improving.set(req.user!.id, [...list, now]);
  try {
    res.json({ prompt: await improvePrompt(body.data.prompt, body.data.product, body.data.style ?? "vector") });
  } catch (e) {
    if (e instanceof DesignError) return res.status(422).json({ error: e.message });
    console.error("improve", (e as Error).message);
    res.status(502).json({ error: "Couldn't improve it right now. Please try again." });
  }
});

api.get("/designs/mine", (req, res) => res.json(store.designsBy(req.user!.id)));

// Publish a design to the feed (with the maker's first name), or take it off.
api.put("/designs/:id/publish", (req, res) => {
  const on = z.object({ on: z.boolean() }).safeParse(req.body);
  if (!on.success) return res.status(400).json({ error: "Something went wrong. Please try again." });
  const d = store.setPublished(String(req.params.id), req.user!.id, on.data.on);
  if (!d) return res.status(404).json({ error: "That design isn't yours." });
  res.json(d);
});

// Saved designs: the ones someone bookmarked, from anywhere in the app.
const anyDesign = (id: string) => store.getDesign(id) ?? catalogDesign(id);
api.get("/saved", (req, res) => {
  const me = req.user!.id;
  res.json(store.savedIds(me).map(anyDesign).filter((d): d is Design => !!d).map((d) => (d.userId === me ? d : publicDesign(d))));
});
api.put("/saved/:id", (req, res) => {
  if (!anyDesign(req.params.id)) return res.status(404).json({ error: "Design not found" });
  res.json({ ids: store.setSaved(req.user!.id, req.params.id, req.body?.on !== false) });
});

// Design chats, so a conversation is never lost. Each reply points at a saved design.
api.get("/chats", (req, res) => {
  const me = req.user!.id;
  res.json(
    store.chats(me).map((c) => ({
      ...c,
      items: c.items.map((i) => (i.role === "ai" ? { ...i, design: ((d) => (d && (d.userId === me ? d : publicDesign(d))) ?? null)(anyDesign(i.designId)) } : i)),
    })),
  );
});
const ChatAdd = z.object({
  chatId: z.string().max(40).nullable(),
  items: z
    .array(z.union([z.object({ role: z.literal("user"), text: z.string().trim().min(1).max(400) }), z.object({ role: z.literal("ai"), designId: z.string().max(40) })]))
    .min(1)
    .max(4),
});
api.post("/chats", (req, res) => {
  const body = ChatAdd.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "Bad chat message" });
  const me = req.user!.id;
  // replies must be the person's own designs
  if (body.data.items.some((i) => i.role === "ai" && store.getDesign(i.designId)?.userId !== me)) return res.status(403).json({ error: "Not your design" });
  const c = store.addChatItems(me, body.data.chatId, body.data.items.map((i) => ({ ...i, at: Date.now() })));
  res.json({ id: c.id, title: c.title });
});
api.delete("/chats/:id", (req, res) => {
  store.deleteChat(req.user!.id, req.params.id);
  res.json({ ok: true });
});

api.get("/designs/:id", (req, res) => {
  const d = store.getDesign(req.params.id) ?? catalogDesign(req.params.id);
  if (!d) return res.status(404).json({ error: "Design not found" });
  res.json(d.userId === req.user!.id ? d : publicDesign(d));
});

const CreateOrder = z.object({
  designId: z.string(),
  variant: z.enum(["A", "B", "C"]),
  size: z.enum(SIZES as [string, ...string[]]),
  qty: z.number().int().min(1).max(50),
  phone: z.string().trim().min(7).max(30),
  address: z.string().trim().min(5).max(200),
  addressNote: z.string().trim().max(200).optional(),
  location: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).optional(),
  deliveryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  deliveryWindow: z.string().regex(/^\d{2}:\d{2}-\d{2}:\d{2}$/).optional(),
  // where the person placed the design; each spot at most once
  prints: z
    .array(z.object({ spot: z.enum(["chest", "pocket", "back", "neck", "sleeveL", "sleeveR"]), x: z.number().finite(), y: z.number().finite(), w: z.number().finite() }))
    .max(6)
    .refine((a) => new Set(a.map((p) => p.spot)).size === a.length)
    .optional(),
});
api.post("/orders", async (req, res) => {
  const body = CreateOrder.safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: "Add your phone and delivery address." });
  const d = store.getDesign(body.data.designId) ?? catalogDesign(body.data.designId);
  if (!d || !d.variants.some((v) => v.key === body.data.variant)) return res.status(404).json({ error: "Design not found" });
  const order: Order = {
    id: store.nextOrderId(),
    userId: req.user!.id,
    designId: d.id,
    variant: body.data.variant,
    product: d.product,
    size: body.data.size as Order["size"],
    qty: body.data.qty,
    amount: config.prices[d.product] * body.data.qty,
    status: orderRequests() ? "requested" : "awaiting_payment",
    phone: body.data.phone,
    address: body.data.address,
    ...(body.data.addressNote ? { addressNote: body.data.addressNote } : {}),
    ...(body.data.location ? { location: body.data.location } : {}),
    ...(body.data.deliveryDate ? { deliveryDate: body.data.deliveryDate } : {}),
    ...(body.data.deliveryWindow ? { deliveryWindow: body.data.deliveryWindow } : {}),
    ...(body.data.prints && d.brief.print !== "No print" ? { prints: body.data.prints.map((p) => clampPrint(d.product, p)) } : {}),
    history: [{ status: orderRequests() ? "requested" : "awaiting_payment", at: Date.now() }],
    createdAt: Date.now(),
  };
  store.addOrder(order);
  if (d.userId === req.user!.id) store.updateDesign(d.id, { chosen: body.data.variant });
  // No payment: the team gets the request and calls the customer.
  if (orderRequests()) {
    void sendRequest(order);
    return res.json({ order, invoiceLink: null });
  }
  let invoiceLink: string | null = null;
  if (!demoPayments()) {
    try {
      invoiceLink = await createInvoiceLink(order, `Forma ${d.product === "hoodie" ? "hoodie" : "T-shirt"}`);
    } catch (e) {
      console.error("invoice", e);
      return res.status(502).json({ error: "Payment is unavailable right now." });
    }
  }
  res.json({ order, invoiceLink });
});

// Used only while no payment provider is set up (hackathon demo).
api.post("/orders/:id/demo-pay", async (req, res) => {
  if (!demoPayments()) return res.status(403).json({ error: "Demo payments are off." });
  const o = store.getOrder(req.params.id);
  if (!o || o.userId !== req.user!.id) return res.status(404).json({ error: "Order not found" });
  if (o.status === "awaiting_payment") {
    store.updateOrder(o.id, { status: "paid" });
    await sendToShop(store.getOrder(o.id)!);
  }
  res.json(store.getOrder(o.id));
});

// Forma Plus: paid once with Click or Payme, on for 30 days.
api.post("/plan", async (req, res) => {
  if (!planOpen()) return res.status(403).json({ error: "Forma Plus opens soon.", code: "soon" });
  const p = store.addPlanPurchase(req.user!.id);
  let invoiceLink: string | null = null;
  if (!demoPayments()) {
    try {
      invoiceLink = await createPlanInvoiceLink(p);
    } catch (e) {
      console.error("plan invoice", e);
      return res.status(502).json({ error: "Payment is unavailable right now." });
    }
  }
  res.json({ purchase: p, invoiceLink });
});
api.get("/plan/:id", (req, res) => {
  const p = store.getPlanPurchase(req.params.id);
  if (!p || p.userId !== req.user!.id) return res.status(404).json({ error: "Not found" });
  res.json({ purchase: p, allowance: store.allowance(req.user!.id) });
});
// Used only while no payment provider is set up (hackathon demo).
api.post("/plan/:id/demo-pay", async (req, res) => {
  // Never: Forma Plus is only switched on by a real payment.
  if (!demoPayments() || !planOpen()) return res.status(403).json({ error: "Forma Plus opens soon.", code: "soon" });
  const p = store.getPlanPurchase(req.params.id);
  if (!p || p.userId !== req.user!.id) return res.status(404).json({ error: "Not found" });
  if (store.activatePlan(p.id)) void planActivated(p.userId);
  res.json({ purchase: store.getPlanPurchase(p.id), allowance: store.allowance(req.user!.id) });
});

api.get("/orders", (req, res) => res.json(store.ordersBy(req.user!.id).map(withDesign)));
api.get("/orders/:id", (req, res) => {
  const o = store.getOrder(req.params.id);
  if (!o || o.userId !== req.user!.id) return res.status(404).json({ error: "Order not found" });
  res.json(withDesign(o));
});

app.use("/api", api);
// Painted artwork saved from Higgsfield (file names are random and never change).
app.use("/art", express.static(ART_DIR, { immutable: true, maxAge: "365d", fallthrough: false }));
// The owner's statistics page, separate from the Mini App.
app.use("/admin", adminRouter);
// The print shop's page: orders with delivery details, separate from the Mini App.
app.use("/shop", shopRouter);

// Landing page for people who open the link outside Telegram.
// (read once in production; on every request while developing, so edits show up)
const landingFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "landing.html");
const landing = fs.readFileSync(landingFile, "utf8");
app.get("/welcome", (_req, res) => res.type("html").send(config.isProd ? landing : fs.readFileSync(landingFile, "utf8")));

function publicDesign(d: Design) {
  return { ...d, userId: 0 };
}
function withDesign(o: Order) {
  const d = store.getDesign(o.designId) ?? catalogDesign(o.designId);
  return { ...o, design: d ? publicDesign(d) : null };
}

if (config.isProd) {
  const dist = path.resolve("dist/web");
  app.use(express.static(dist));
  app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

const server = app.listen(config.port, () => console.log(`Forma API on :${config.port}`));

// Older painted designs were saved with their flat background (a square on the fabric).
// Once after start, cut those backgrounds out, one at a time, in the background.
setTimeout(async () => {
  const todo = store.needsCutout();
  let done = 0;
  for (const { d, v } of todo) {
    try {
      const r = await makePrintReady(v.image!, v.garmentColor);
      if (r.cutout) (store.markCutout(d.id, v.key), done++);
    } catch (e) {
      console.warn("cutout", d.id, (e as Error).message);
    }
  }
  if (todo.length) console.log(`Backgrounds cut out of ${done} of ${todo.length} older designs.`);
}, 5000);
setupBot();

void checkPainting();
void checkClaude();
setInterval(() => void checkClaude(), 10 * 60 * 1000).unref();

// The painted Uzbek designs also go into each admin's My designs (once).
for (const id of config.adminIds) {
  const n = store.giveDesigns(id, "painted-uz", PAINTED);
  if (n) console.log(`Added ${n} painted designs to My designs of admin ${id}`);
}

// Railway stops the old copy with SIGTERM on every deploy. Exit cleanly so that
// isn't reported as a crash.
for (const sig of ["SIGTERM", "SIGINT"] as const) {
  process.on(sig, async () => {
    console.log(`${sig}: shutting down`);
    await stopBot();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
