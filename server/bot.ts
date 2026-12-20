import { placementPicture, printLines } from "./placement.ts";
import { Bot, InlineKeyboard, InputFile } from "grammy";
import { config } from "./config.ts";
import { store } from "./store.ts";
import { catalogDesign } from "./catalog.ts";
import { approveLogin } from "./weblogin.ts";
import { artFile } from "./paint.ts";
import type { Order, OrderStatus, PlanPurchase } from "../shared/types.ts";

export const bot = config.botToken ? new Bot(config.botToken) : null;
let username = "";
export const botUsername = () => username;
export const stopBot = async () => {
  if (bot?.isRunning()) await bot.stop().catch(() => undefined);
};

export const SHOP_NEXT: Partial<Record<OrderStatus, { status: OrderStatus; label: string }>> = {
  requested: { status: "sent", label: "Confirmed" },
  sent: { status: "printing", label: "Printing" },
  printing: { status: "delivering", label: "Out for delivery" },
  delivering: { status: "delivered", label: "Delivered" },
};
// What the bot says to customers, in English, Russian and Uzbek (Latin).
type Lang = "en" | "ru" | "uz";
const langOf = (code?: string): Lang => (code?.startsWith("ru") ? "ru" : code?.startsWith("uz") ? "uz" : "en");
const TEXT = {
  en: {
    start: "Describe a T-shirt or hoodie. Forma designs three versions, a print shop in Tashkent makes yours, and it arrives the next day.",
    design: "Design something",
    track: "Track order",
    open: "Open",
    hoodie: "hoodie",
    tee: "T-shirt",
    order: (product: string, id: string, text: string) => `Your ${product} (${id}) ${text}`,
    plan: (n: number, until: string) => `Forma Plus is on: ${n} designs until ${until}.`,
    status: { requested: "request is in. We'll call you soon to confirm it.", sent: "is confirmed and at the print shop", printing: "is being printed right now", delivering: "is on its way to you", delivered: "has been delivered. Enjoy it!" } as Partial<Record<OrderStatus, string>>,
  },
  ru: {
    start: "Опишите футболку или худи. Forma нарисует три варианта, типография в Ташкенте напечатает ваш, и он приедет на следующий день.",
    design: "Создать дизайн",
    track: "Отследить заказ",
    open: "Открыть",
    hoodie: "худи",
    tee: "футболка",
    order: (product: string, id: string, text: string) => `Ваш заказ ${id} (${product}) ${text}`,
    plan: (n: number, until: string) => `Forma Plus подключён: ${n} дизайнов до ${until}.`,
    status: { requested: "— заявка принята. Мы скоро позвоним, чтобы подтвердить.", sent: "подтверждён и уже в типографии", printing: "печатается прямо сейчас", delivering: "едет к вам", delivered: "доставлен. Носите с удовольствием!" } as Partial<Record<OrderStatus, string>>,
  },
  uz: {
    start: "Futbolka yoki xudini tasvirlab bering. Forma uchta variant chizadi, Toshkentdagi bosmaxona sizga tayyorlaydi va u ertasi kuni yetib keladi.",
    design: "Dizayn yaratish",
    track: "Buyurtmani kuzatish",
    open: "Ochish",
    hoodie: "xudi",
    tee: "futbolka",
    order: (product: string, id: string, text: string) => `Buyurtmangiz ${id} (${product}) ${text}`,
    plan: (n: number, until: string) => `Forma Plus yoqildi: ${until} gacha ${n} ta dizayn.`,
    status: { requested: "— so'rov qabul qilindi. Tasdiqlash uchun tez orada qo'ng'iroq qilamiz.", sent: "tasdiqlandi va bosmaxonaga yetib keldi", printing: "hozir bosilmoqda", delivering: "sizga yo'lda", delivered: "yetkazildi. Maroqlanib kiying!" } as Partial<Record<OrderStatus, string>>,
  },
};

function openButton(label: string, path = "") {
  return new InlineKeyboard().webApp(label, config.webAppUrl + path);
}

function productName(o: Order, l: Lang = "en") {
  return o.product === "hoodie" ? TEXT[l].hoodie : TEXT[l].tee;
}

export async function notifyCustomer(o: Order) {
  const l = langOf(store.userLang(o.userId));
  const text = TEXT[l].status[o.status];
  if (!bot || !text) return;
  await bot.api
    .sendMessage(o.userId, TEXT[l].order(productName(o, l), o.id, text), { reply_markup: openButton(TEXT[l].track, `?order=${o.id}`) })
    .catch((e) => console.error("notify customer", e.message));
}

// Tells someone their Forma Plus is on, with how many designs and until when.
export async function planActivated(userId: number) {
  const l = langOf(store.userLang(userId));
  const a = store.allowance(userId);
  if (!bot || !a.plan) return;
  const until = new Date(a.plan.until).toLocaleDateString(l === "en" ? "en-GB" : l === "ru" ? "ru-RU" : "uz-Latn-UZ", { day: "numeric", month: "long", timeZone: "Asia/Tashkent" });
  await bot.api
    .sendMessage(userId, TEXT[l].plan(a.plan.left, until), { reply_markup: openButton(TEXT[l].design) })
    .catch((e) => console.error("notify plan", e.message));
}

// Called once an order is paid: posts it to the print shop group with the print file.
// Group buttons: the next status, and a link to the shop page for delivery details.
function shopKeyboard(id: string, next?: OrderStatus) {
  const kb = new InlineKeyboard();
  const step = Object.values(SHOP_NEXT).find((s) => s!.status === next);
  if (step) kb.text(`Mark ${step.label.toLowerCase()}`, `st:${id}:${step.status}`).row();
  if (config.webAppUrl.startsWith("https://")) kb.url("Open shop page", `${config.webAppUrl}/shop/`);
  return kb;
}

// Moves an order one step along (from the group buttons or the shop page) and tells the customer.
// Only the next step is allowed, so the two places can't push an order backwards.
export async function advanceOrder(id: string, status: string): Promise<{ order: Order } | { error: string }> {
  const o = store.getOrder(id);
  if (!o) return { error: "Order not found" };
  if (SHOP_NEXT[o.status]?.status !== status) return { error: "Already updated" };
  const updated = store.updateOrder(id, { status: status as OrderStatus })!;
  await notifyCustomer(updated);
  return { order: updated };
}

// A new order request (no payment): the customer hears we'll call; the shop group
// gets the order with "contact the customer" and a button to mark it confirmed.
export async function sendRequest(o: Order) {
  return sendToShop(o, true);
}

export async function sendToShop(o: Order, request = false) {
  if (!request) store.updateOrder(o.id, { status: "sent" });
  const order = store.getOrder(o.id)!;
  void notifyCustomer(order);
  // Where new orders go: the print shop's group if one is set, otherwise straight
  // to the admins (ADMIN_IDS) as a message from the bot.
  const chats = config.shopChatId ? [config.shopChatId] : config.adminIds.map(String);
  if (!bot || !chats.length) return;
  const design = store.getDesign(order.designId) ?? catalogDesign(order.designId);
  const variant = design?.variants.find((v) => v.key === order.variant);
  // No customer details here: phone and address are only on the shop page.
  const caption = [
    request ? `New order request ${order.id} · not paid · call the customer to confirm` : `New order ${order.id}`,
    `${productName(order)} · ${order.size} · ${order.qty} pc`,
    `Blank colour: ${variant?.garmentColor ?? "?"} · ${design?.brief.print === "No print" ? "No print (plain blank)" : "Print: DTF"}`,
    ...(variant && design?.brief.print !== "No print" ? printLines(order, variant).map((l) => `• ${l}`) : []),
    ...(order.deliveryDate ? [`Delivery: ${order.deliveryDate}${order.deliveryWindow ? `, ${order.deliveryWindow}` : ""}`] : []),
    `Delivery details are on the shop page.`,
  ].join("\n");
  const kb = shopKeyboard(order.id, request ? "sent" : "printing");
  const pic = variant && design && design.brief.print !== "No print" ? await placementPicture(order, design, variant).catch(() => null) : null;
  for (const chat of chats) {
    try {
      if (variant && design && design.brief.print !== "No print") {
        // where each print goes, as a picture, before the file itself
        if (pic) await bot.api.sendPhoto(chat, new InputFile(pic, `${order.id}-placement.jpg`), { caption: `${order.id} · placement` });
        const painted = variant.image ? artFile(variant.image) : null;
        const file = painted
          ? new InputFile(painted, `${order.id}-${variant.key}${painted.slice(painted.lastIndexOf("."))}`)
          : new InputFile(Buffer.from(variant.svg), `${order.id}-${variant.key}.svg`);
        await bot.api.sendDocument(chat, file, { caption, reply_markup: kb });
      } else {
        await bot.api.sendMessage(chat, caption, { reply_markup: kb });
      }
    } catch (e) {
      // an admin who never pressed Start in the bot can't be messaged
      console.error(`send order ${order.id} to ${chat === config.shopChatId ? "the shop group" : "an admin"}:`, (e as Error).message);
    }
  }
}

export function setupBot() {
  if (!bot) {
    console.warn("BOT_TOKEN is not set: the Telegram bot is off.");
    return;
  }

  bot.command("start", async (ctx) => {
    // Admin page login: the page's link opens the bot with /start login_<code>.
    // The reply says only whether it worked; no data is sent through Telegram.
    if (ctx.match.startsWith("login_") && ctx.from) {
      const { result, role } = approveLogin(ctx.match.slice(6), ctx.from);
      const place = role === "shop" ? "the Forma shop page" : "Forma admin";
      await ctx.reply(
        result === "ok" ? `You're logged in to ${place}. Go back to your browser.`
          : result === "denied" ? `This Telegram account can't open ${place}.`
          : "That login link has expired. Open the page again for a new one.",
      );
      return;
    }
    if (ctx.from) store.touchUser(ctx.from);
    const l = langOf(store.userLang(ctx.from?.id ?? 0) ?? ctx.from?.language_code);
    await ctx.reply(TEXT[l].start, { reply_markup: openButton(TEXT[l].design) });
  });

  // Tells anyone their Telegram id, so the owner can put theirs in ADMIN_IDS.
  bot.command("id", async (ctx) => {
    if (ctx.from) await ctx.reply(`Your Telegram id: ${ctx.from.id}`);
  });

  // Payments through Telegram: approve if the order still waits for payment.
  bot.on("pre_checkout_query", async (ctx) => {
    const id = ctx.preCheckoutQuery.invoice_payload;
    if (id.startsWith("P-")) {
      const p = store.getPlanPurchase(id);
      if (p && p.status === "awaiting_payment") await ctx.answerPreCheckoutQuery(true);
      else await ctx.answerPreCheckoutQuery(false, { error_message: "This payment is no longer available." });
      return;
    }
    const o = store.getOrder(id);
    if (o && o.status === "awaiting_payment") await ctx.answerPreCheckoutQuery(true);
    else await ctx.answerPreCheckoutQuery(false, { error_message: "This order is no longer available." });
  });

  bot.on("message:successful_payment", async (ctx) => {
    const id = ctx.message.successful_payment.invoice_payload;
    if (id.startsWith("P-")) {
      const p = store.getPlanPurchase(id);
      if (p && store.activatePlan(id)) await planActivated(p.userId);
      return;
    }
    const o = store.getOrder(id);
    if (!o || o.status !== "awaiting_payment") return;
    store.updateOrder(o.id, { status: "paid" });
    await sendToShop(store.getOrder(o.id)!);
  });

  // Print shop buttons in the group.
  bot.callbackQuery(/^st:(F-\d+):(\w+)$/, async (ctx) => {
    // the shop group's buttons, or an admin's own copy of the order
    const allowed = (config.shopChatId && String(ctx.chat?.id) === config.shopChatId) || (ctx.from && config.adminIds.includes(ctx.from.id));
    if (!allowed) return ctx.answerCallbackQuery();
    const [, id, status] = ctx.match;
    const r = await advanceOrder(id, status);
    const o = "order" in r ? r.order : store.getOrder(id);
    if (o) await ctx.editMessageReplyMarkup({ reply_markup: shopKeyboard(o.id, SHOP_NEXT[o.status]?.status) }).catch(() => undefined);
    await ctx.answerCallbackQuery({ text: "error" in r ? r.error : `${id}: ${status}` });
  });

  bot.catch((err) => console.error("bot error", err.message));
  void bot.start({
    onStart: (me) => {
      username = me.username ?? "";
      console.log(`Bot @${me.username} is running`);
      void configureBotProfile();
    },
  });
}

// Sets the chat menu button, commands and descriptions, so nothing has to be done by hand in @BotFather.
async function configureBotProfile() {
  if (!bot) return;
  const steps: [string, () => Promise<unknown>][] = [
    // Telegram limits how often the name can change, so only set it when it differs.
    ["name", async () => ((await bot.api.getMyName()).name !== "Forma" ? bot.api.setMyName("Forma") : undefined)],
    ["commands", () => bot.api.setMyCommands([{ command: "start", description: "Open Forma" }])],
    ["commands ru", () => bot.api.setMyCommands([{ command: "start", description: "Открыть Forma" }], { language_code: "ru" })],
    ["commands uz", () => bot.api.setMyCommands([{ command: "start", description: "Formani ochish" }], { language_code: "uz" })],
    [
      "short description ru",
      () => bot.api.setMyShortDescription("Опишите футболку или худи. Мы нарисуем, типография в Ташкенте напечатает, завтра она ваша.", { language_code: "ru" }),
    ],
    [
      "short description uz",
      () => bot.api.setMyShortDescription("Futbolka yoki xudini tasvirlang. Biz chizamiz, Toshkentdagi bosmaxona bosadi, ertaga u sizniki.", { language_code: "uz" }),
    ],
    [
      "description ru",
      () =>
        bot.api.setMyDescription(
          ["Превратите пару слов в футболку или худи, которые можно носить.", "", "1. Опишите идею", "2. Выберите один из трёх дизайнов", "3. Оплатите через Click или Payme", "", "Типография в Ташкенте напечатает, и заказ приедет на следующий день."].join("\n"),
          { language_code: "ru" },
        ),
    ],
    [
      "description uz",
      () =>
        bot.api.setMyDescription(
          ["Bir necha so'zni kiysa bo'ladigan futbolka yoki xudiga aylantiring.", "", "1. G'oyangizni yozing", "2. Uchta dizayndan birini tanlang", "3. Click yoki Payme orqali to'lang", "", "Toshkentdagi bosmaxona tayyorlaydi va u ertasi kuni yetib keladi."].join("\n"),
          { language_code: "uz" },
        ),
    ],
    [
      "short description",
      () => bot.api.setMyShortDescription("Describe a T-shirt or hoodie. We design it, a Tashkent print shop makes it, it's yours tomorrow."),
    ],
    [
      "description",
      () =>
        bot.api.setMyDescription(
          [
            "Turn a few words into a T-shirt or hoodie you can wear.",
            "",
            "1. Describe your idea",
            "2. Pick one of three designs",
            "3. Pay with Click or Payme",
            "",
            "A print shop in Tashkent makes it, and it arrives the next day.",
          ].join("\n"),
        ),
    ],
  ];
  if (config.webAppUrl.startsWith("https://")) {
    steps.push([
      "menu button",
      () => bot.api.setChatMenuButton({ menu_button: { type: "web_app", text: "Open", web_app: { url: config.webAppUrl } } }),
    ]);
  } else {
    console.warn("WEBAPP_URL is not an https URL: the bot's menu button was not set.");
  }
  for (const [name, run] of steps) await run().catch((e) => console.error(`bot ${name}`, (e as Error).message));
}

export async function createInvoiceLink(o: Order, title: string) {
  if (!bot) throw new Error("Bot is not configured");
  return bot.api.createInvoiceLink(
    title,
    `${o.qty} × ${o.product === "hoodie" ? "hoodie" : "T-shirt"}, size ${o.size}. Printed in Tashkent, delivered next day.`,
    o.id,
    config.providerToken,
    "UZS",
    [{ label: title, amount: o.amount * 100 }],
  );
}

export async function createPlanInvoiceLink(p: PlanPurchase) {
  if (!bot) throw new Error("Bot is not configured");
  const { designs, days } = config.plan;
  return bot.api.createInvoiceLink(
    "Forma Plus",
    `${designs} designs for ${days} days. Paid once, no automatic renewal.`,
    p.id,
    config.providerToken,
    "UZS",
    [{ label: "Forma Plus", amount: p.amount * 100 }],
  );
}
