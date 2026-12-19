// The owner's statistics, as a separate web page at /admin (not part of the Mini App).
// Only the owner can log in, with the username and password set on the server (see weblogin.ts).
import express from "express";
import { store } from "./store.ts";
import { webLogin, readPage } from "./weblogin.ts";

export const adminRouter = express.Router();
const signedIn = webLogin(adminRouter, "admin", readPage("admin.html"), "password");

adminRouter.get("/stats", signedIn, (_req, res) => {
  res.json(store.adminStats());
});
