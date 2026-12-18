import { Bot, InlineKeyboard, InputFile } from "grammy";
import { config } from "./config.ts";
import { store } from "./store.ts";
import { catalogDesign } from "./catalog.ts";
import type { Order, OrderStatus } from "../shared/types.ts";

export const bot = config.botToken ? new Bot(config.botToken) : null;
let username = "";
export const botUsername = () => username;
export const stopBot = async () => {
  if (bot?.isRunning()) await bot.stop().catch(() => undefined);
};

const SHOP_NEXT: Partial<Record<OrderStatus, { status: OrderStatus; label: string }>> = {
  sent: { status: "printing", label: "Printing" },
  printing: { status: "delivering", label: "Out for delivery" },
  delivering: { status: "delivered", label: "Delivered" },
};
const CUSTOMER_TEXT: Partial<Record<OrderStatus, string>> = {
  sent: "is at the print shop",
  printing: "is being printed right now",
  delivering: "is on its way to you",
  delivered: "has been delivered. Enjoy it!",
};

function openButton(label = "Open Forma", path = "") {
  return new InlineKeyboard().webApp(label, config.webAppUrl + path);
}

function productName(o: Order) {
  return o.product === "hoodie" ? "hoodie" : "T-shirt";
}

export async function notifyCustomer(o: Order) {
  const text = CUSTOMER_TEXT[o.status];
  if (!bot || !text) return;
  await bot.api
    .sendMessage(o.userId, `Your ${productName(o)} (${o.id}) ${text}`, { reply_markup: openButton("Track order", `?order=${o.id}`) })
    .catch((e) => console.error("notify customer", e.message));
}

// Called once an order is paid: posts it to the print shop group with the print file.
export async function sendToShop(o: Order) {
  store.updateOrder(o.id, { status: "sent" });
  const order = store.getOrder(o.id)!;
  void notifyCustomer(order);
  if (!bot || !config.shopChatId) return;
  const design = store.getDesign(order.designId) ?? catalogDesign(order.designId);
  const variant = design?.variants.find((v) => v.key === order.variant);
  const caption = [
    `New order ${order.id}`,
    `${productName(order)} · ${order.size} · ${order.qty} pc`,
    `Blank colour: ${variant?.garmentColor ?? "?"} · ${design?.brief.print === "No print" ? "No print (plain blank)" : "Print: chest, DTF"}`,
    `Phone: ${order.phone ?? "-"}`,
    `Address: ${order.address ?? "-"}`,
  ].join("\n");
  const kb = new InlineKeyboard().text("Mark printing", `st:${order.id}:printing`);
  try {
    if (variant && design?.brief.print !== "No print") {
      await bot.api.sendDocument(config.shopChatId, new InputFile(Buffer.from(variant.svg), `${order.id}-${variant.key}.svg`), {
        caption,
        reply_markup: kb,
      });
    } else {
      await bot.api.sendMessage(config.shopChatId, caption, { reply_markup: kb });
    }
  } catch (e) {
    console.error("send to shop", (e as Error).message);
  }
}

export function setupBot() {
  if (!bot) {
    console.warn("BOT_TOKEN is not set: the Telegram bot is off.");
    return;
  }

  bot.command("start", async (ctx) => {
    if (ctx.from) store.touchUser(ctx.from);
    await ctx.reply(
      "Describe a T-shirt or hoodie. Forma designs three versions, a print shop in Tashkent makes yours, and it arrives the next day.",
      { reply_markup: openButton("Design something") },
    );
  });

  bot.command("stats", async (ctx) => {
    if (String(ctx.chat.id) !== config.shopChatId) return;
    const s = store.stats();
    await ctx.reply(`Users ${s.users} · Designs ${s.designs} · Paid orders ${s.paidOrders} · Revenue ${s.revenue.toLocaleString("ru-RU")} so'm`);
  });

  // Payments through Telegram: approve if the order still waits for payment.
  bot.on("pre_checkout_query", async (ctx) => {
    const o = store.getOrder(ctx.preCheckoutQuery.invoice_payload);
    if (o && o.status === "awaiting_payment") await ctx.answerPreCheckoutQuery(true);
    else await ctx.answerPreCheckoutQuery(false, { error_message: "This order is no longer available." });
  });

  bot.on("message:successful_payment", async (ctx) => {
    const o = store.getOrder(ctx.message.successful_payment.invoice_payload);
    if (!o || o.status !== "awaiting_payment") return;
    store.updateOrder(o.id, { status: "paid" });
    await sendToShop(store.getOrder(o.id)!);
  });

  // Print shop buttons in the group.
  bot.callbackQuery(/^st:(F-\d+):(\w+)$/, async (ctx) => {
    if (String(ctx.chat?.id) !== config.shopChatId) return ctx.answerCallbackQuery();
    const [, id, status] = ctx.match;
    const o = store.updateOrder(id, { status: status as OrderStatus });
    if (!o) return ctx.answerCallbackQuery({ text: "Order not found" });
    await notifyCustomer(o);
    const next = SHOP_NEXT[o.status];
    await ctx.editMessageReplyMarkup({
      reply_markup: next ? new InlineKeyboard().text(`Mark ${next.label.toLowerCase()}`, `st:${o.id}:${next.status}`) : undefined,
    });
    await ctx.answerCallbackQuery({ text: `${o.id}: ${status}` });
  });

  bot.catch((err) => console.error("bot error", err.message));
  void bot.start({ onStart: (me) => ((username = me.username ?? ""), console.log(`Bot @${me.username} is running`)) });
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
