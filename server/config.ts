export const config = {
  botToken: process.env.BOT_TOKEN ?? "",
  webAppUrl: process.env.WEBAPP_URL ?? "",
  providerToken: process.env.PAYMENT_PROVIDER_TOKEN ?? "",
  shopChatId: process.env.SHOP_CHAT_ID ?? "",
  dataDir: process.env.DATA_DIR ?? "./data",
  port: Number(process.env.PORT ?? 3000),
  isProd: process.env.NODE_ENV === "production",
  prices: {
    tee: Number(process.env.PRICE_TEE_UZS ?? 150000),
    hoodie: Number(process.env.PRICE_HOODIE_UZS ?? 250000),
  },
};
export const demoPayments = () => !config.providerToken;
