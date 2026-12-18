# Forma

**From imagination to product.** Describe or sketch something, let AI design it, then have it made and shipped to you.

Built for the 0to1 hackathon.

## The idea

Most AI design tools stop at a picture. Forma closes the loop: every design it generates fits real manufacturing limits (print area, resolution, colour count, base product), so you can order anything it makes.

## Flow

1. **Imagine**: describe an item ("a hoodie inspired by Andalusian tilework, muted sage") or upload a sketch.
2. **Design**: AI writes a design brief and generates three versions you can refine by chatting.
3. **Make it real**: see realistic product mockups plus an auto-generated tech pack (materials, print placement, colours, print-ready file).
4. **Order & ship**: check out, and the order goes to a print-on-demand partner, with tracking.

## Categories (MVP)

- Clothing: tees, hoodies
- Home goods: pillows, mugs, posters
- Accessories: totes, phone cases

## Planned stack

- Next.js web app
- Claude for design briefs, edits and tech packs
- An image-generation model for artwork
- Print-on-demand API (e.g. Printful) for mockups and fulfilment
- Stripe (test mode) for checkout
- Railway for deployment

## Status

Design phase: product screens are being designed before the build starts.
