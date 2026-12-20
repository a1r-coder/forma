// The print shop's page at /shop: paid orders with the customer's phone and
// delivery address, the print file, and buttons to move each order along.
// Customer details are only shown here, never in the Telegram group.
import express from "express";
import { store } from "./store.ts";
import { catalogDesign } from "./catalog.ts";
import { advanceOrder, SHOP_NEXT } from "./bot.ts";
import { webLogin, readPage } from "./weblogin.ts";
import { artFile } from "./paint.ts";
import { placementPicture, printLines } from "./placement.ts";

export const shopRouter = express.Router();
const signedIn = webLogin(shopRouter, "shop", readPage("shop.html"));

const designOf = (id: string) => store.getDesign(id) ?? catalogDesign(id);

// The order list, print files, placement pictures and status buttons. Used by the
// print shop's page and by the admin page's Orders section, each behind its own login.
export function orderRoutes(router: express.Router, signedIn: express.RequestHandler) {
  router.get("/orders", signedIn, (_req, res) => {
    res.json(
      store.shopOrders().map((o) => {
        const d = designOf(o.designId);
        const v = d?.variants.find((x) => x.key === o.variant);
        return {
          id: o.id,
          status: o.status,
          next: SHOP_NEXT[o.status]?.status ?? null,
          product: o.product,
          size: o.size,
          qty: o.qty,
          amount: o.amount,
          phone: o.phone ?? "",
          addressNote: o.addressNote ?? "",
          location: o.location ?? null,
          delivery: o.deliveryDate ? `${o.deliveryDate}${o.deliveryWindow ? ` · ${o.deliveryWindow}` : ""}` : "",
          address: o.address ?? "",
          name: store.user(o.userId)?.name ?? "",
          createdAt: o.createdAt,
          history: o.history,
          design: v
            ? { name: v.name, garmentColor: v.garmentColor, placement: v.placement ?? "chest", print: d!.brief.print, svg: d!.brief.print === "No print" ? null : v.svg, image: v.image ?? null, prints: d!.brief.print === "No print" ? [] : printLines(o, v) }
            : null,
        };
      }),
    );
  });

  // The artwork as a file the shop can print from.
  router.get("/orders/:id/file", signedIn, (req, res) => {
    const o = store.getOrder(String(req.params.id));
    const v = o && designOf(o.designId)?.variants.find((x) => x.key === o.variant);
    if (!o || !v) return res.status(404).json({ error: "Order not found" });
    // a painted design prints from the picture itself
    const file = v.image ? artFile(v.image) : null;
    if (file) return res.download(file, `${o.id}-${v.key}${file.slice(file.lastIndexOf("."))}`);
    res.setHeader("Content-Disposition", `attachment; filename="${o.id}-${v.key}.svg"`);
    res.type("image/svg+xml").send(v.svg);
  });

  // Where each print goes, as a picture: front and back with sizes.
  router.get("/orders/:id/placement.jpg", signedIn, async (req, res) => {
    const o = store.getOrder(String(req.params.id));
    const d = o && designOf(o.designId);
    const v = d?.variants.find((x) => x.key === o!.variant);
    if (!o || !d || !v || d.brief.print === "No print") return res.status(404).json({ error: "Order not found" });
    const pic = await placementPicture(o, d, v);
    if (!pic) return res.status(500).json({ error: "Couldn't draw the placement" });
    res.type("jpeg").send(pic);
  });

  router.post("/orders/:id/status", signedIn, async (req, res) => {
    const r = await advanceOrder(String(req.params.id), String(req.body?.status ?? ""));
    if ("error" in r) return res.status(409).json({ error: r.error });
    res.json({ ok: true, status: r.order.status });
  });
}
orderRoutes(shopRouter, signedIn);
