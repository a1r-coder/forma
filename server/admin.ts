// The owner's statistics, as a separate web page at /admin (not part of the Mini App).
// Only Telegram accounts in ADMIN_IDS can log in (see weblogin.ts).
import express from "express";
import { store } from "./store.ts";
import { webLogin, readPage } from "./weblogin.ts";

export const adminRouter = express.Router();
const signedIn = webLogin(adminRouter, "admin", readPage("admin.html"));

adminRouter.get("/stats", signedIn, (_req, res) => {
  res.json(store.adminStats());
});
