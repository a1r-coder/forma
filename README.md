# Forma

**From imagination to product.** Describe or sketch something, let AI design it, then have it made and shipped to you.

Built at the Zero to One AI hackathon (Founders Hub, Tashkent, 18–20 Dec 2026).

## The idea

Most AI design tools stop at a picture. Forma closes the loop: every design it generates fits real manufacturing limits (print area, resolution, colour count, base product), so you can order anything it makes.

## Flow

1. **Imagine**: describe an item ("a hoodie inspired by Andalusian tilework, muted sage") or upload a sketch.
2. **Design**: AI writes a design brief and generates three versions you can refine by chatting.
3. **Make it real**: see realistic product mockups plus an auto-generated tech pack (materials, print placement, colours, print-ready file).
4. **Order & deliver**: pay with Click or Payme; the tech pack goes to a partner print shop in Tashkent, and the piece is delivered the next day.

## MVP scope

- T-shirts and hoodies only
- Single orders and team orders (one design, mixed sizes)

## Planned stack

- Next.js web app
- Claude for design briefs, edits and tech packs
- Higgsfield for artwork generation
- Click / Payme for payments
- A local Tashkent print shop (DTF printing) for fulfilment
- Railway for deployment

## How it works

- **Telegram Mini App** (`web/`): React screens built from the Forma design. Runs full screen inside Telegram.
- **Server** (`server/`): one Node process that serves the app, the API and the Telegram bot.
  - Checks every request's Telegram `initData` signature, so only real Telegram users can call the API.
  - `ai.ts` asks Claude (`claude-opus-5-5`) for a design brief and three print-ready SVG artworks. `svg.ts` strips anything that isn't plain vector drawing.
  - Payments use Telegram's built-in invoices with the Click or Payme provider token from BotFather. With no token set, the app uses clearly labelled test payments.
  - Each paid order is posted to the print shop's Telegram group with the print file and buttons (Printing → Out for delivery → Delivered). Each tap messages the customer.
  - Orders and designs are saved in `DATA_DIR/forma.json`.

## Run locally

```bash
npm install
cp .env.example .env   # fill in what you have
npm run dev            # API on :3000, app on :5173
```

Outside Telegram the app uses a local test user, so you can click through it in a browser.

## Deploy (Railway)

1. Create the bot with @BotFather and copy its token.
2. Deploy this repo on Railway. Build: `npm run build`, start: `npm start`. Add a volume at `/data` and set `DATA_DIR=/data`.
3. Set the variables from `.env.example`. `WEBAPP_URL` defaults to the Railway domain.
4. On start the bot sets its own menu button (opens the Mini App), commands and description. To open Forma from a link like `t.me/<bot>/app`, also add a Mini App in @BotFather (`/newapp`) with the same domain.
5. Add the bot to the print shop's group, send any message, and set `SHOP_CHAT_ID` to that group's id. The group gets each paid order with its print file, but no customer details.
6. Staff send `/id` to the bot; put their ids in `SHOP_IDS` and yours in `ADMIN_IDS`. The print shop works from `/shop` (orders, phone, address, print files, status buttons) and you see statistics at `/admin`. Both log in through the bot.
7. Optional: put a Higgsfield key (`id:secret`) in `HF_CREDENTIALS`. When someone asks for a painting, photo or illustration, Forma paints it with Higgsfield; the print shop gets the full-size picture. Without it those requests get vector designs.
