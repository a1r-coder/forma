export const config = {
  botToken: process.env.BOT_TOKEN ?? "",
  // Railway gives every service with a domain RAILWAY_PUBLIC_DOMAIN, so WEBAPP_URL is optional there.
  webAppUrl:
    process.env.WEBAPP_URL || (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : ""),
  providerToken: process.env.PAYMENT_PROVIDER_TOKEN ?? "",
  shopChatId: process.env.SHOP_CHAT_ID ?? "",
  // Telegram user ids (comma separated) who can open the admin panel. Send /id to the bot to get yours.
  adminIds: (process.env.ADMIN_IDS ?? "").split(",").map((s) => Number(s.trim())).filter(Boolean),
  // Telegram user ids of print shop staff who can open /shop (admins can too).
  shopIds: (process.env.SHOP_IDS ?? "").split(",").map((s) => Number(s.trim())).filter(Boolean),
  dataDir: process.env.DATA_DIR ?? "./data",
  port: Number(process.env.PORT ?? 3000),
  isProd: process.env.NODE_ENV === "production",
  prices: {
    tee: Number(process.env.PRICE_TEE_UZS ?? 150000),
    hoodie: Number(process.env.PRICE_HOODIE_UZS ?? 250000),
  },
  // Designing costs an AI call each time, so it is limited: a few free tries,
  // then Forma Plus (paid once for 30 days). Every paid order adds a few more.
  plan: {
    price: Number(process.env.PRICE_PLAN_UZS ?? 49000),
    designs: 50,
    days: 30,
    free: 10,
    orderBonus: 5,
  },
};
export const demoPayments = () => !config.providerToken;
// Forma Plus is sold only with a real payment provider. Until then the button
// says it opens soon, and nobody can switch it on for free.
export const planOpen = () => !!config.providerToken;
// Orders are requests for now: no payment, the team calls the customer to confirm.
// Set ORDER_PAYMENTS=on to take payment in Telegram again.
export const orderRequests = () => process.env.ORDER_PAYMENTS !== "on";
