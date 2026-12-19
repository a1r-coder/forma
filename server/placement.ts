// What the print shop needs to know about where each print goes: a list in
// words ("Back · 30 × 30 cm · top edge 9 cm below the collar · centred") and a
// placement picture: the garment in its colour, front and back, with every print
// drawn where the customer put it and its size written beside it.
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import type { Design, Order, PrintSpot, Side, Variant } from "../shared/types.ts";
import { cm, defaultPrints, describePrint, spotDef } from "../shared/spots.ts";
import { artFile } from "./paint.ts";

const GARMENT_DIRS = [path.resolve("dist/web/garments"), path.resolve("web/public/garments")];
const garmentPhoto = (product: string, side: Side) => {
  for (const dir of GARMENT_DIRS) {
    const f = path.join(dir, `${product}-${side}.webp`);
    if (fs.existsSync(f)) return f;
  }
  return null;
};

// Orders placed before the editor existed print where the design was drawn for.
export const printsOf = (o: Order, v: Variant) => o.prints ?? defaultPrints(o.product, v);

export function printLines(o: Order, v: Variant): string[] {
  const lines = printsOf(o, v).map((p) => describePrint(o.product, p));
  if (v.placement === "sleeves") lines.unshift("Pattern repeated down both sleeves");
  if (v.placement === "hem") lines.unshift("Pattern repeated as a band around the hem");
  return lines;
}

async function artPng(v: Variant, px: number) {
  const painted = v.image ? artFile(v.image) : null;
  const input = painted ? fs.readFileSync(painted) : Buffer.from(v.svg);
  return sharp(input, { density: painted ? undefined : 300 }).resize(px, px, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
}

async function side(o: Order, v: Variant, s: Side, prints: PrintSpot[]) {
  const photo = garmentPhoto(o.product, s);
  if (!photo) return null;
  const shape = await sharp(photo).resize(1024, 1024, { fit: "fill" }).ensureAlpha().png().toBuffer();
  const color = await sharp({ create: { width: 1024, height: 1024, channels: 4, background: v.garmentColor } })
    .composite([{ input: shape, blend: "dest-in" }]).png().toBuffer();
  const mine = prints.filter((p) => spotDef(o.product, p.spot).side === s);
  const arts = await Promise.all(mine.map(async (p) => ({ input: await artPng(v, Math.round(p.w)), left: Math.round(p.x - p.w / 2), top: Math.round(p.y - p.w / 2) })));
  // sizes and outlines on top, so the shop can check them at a glance
  const marks = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024">${mine
    .map((p) => {
      const x = p.x - p.w / 2, y = p.y - p.w / 2, label = `${cm(p.w)} × ${cm(p.w)} cm`;
      return `<rect x="${x}" y="${y}" width="${p.w}" height="${p.w}" fill="none" stroke="#2F5BFF" stroke-width="3" stroke-dasharray="12 8"/>
        <rect x="${p.x - 95}" y="${y - 52}" width="190" height="40" rx="20" fill="#0E0F10"/>
        <text x="${p.x}" y="${y - 24}" text-anchor="middle" font-family="Arial, sans-serif" font-size="24" font-weight="700" fill="#fff">${label}</text>`;
    })
    .join("")}<text x="40" y="70" font-family="Arial, sans-serif" font-size="40" font-weight="700" fill="#0E0F10">${s === "front" ? "FRONT" : "BACK"}</text></svg>`;
  return sharp(color)
    .composite([...arts, { input: shape, blend: "multiply" }, { input: Buffer.from(marks) }])
    .flatten({ background: "#F2F2EF" })
    .png()
    .toBuffer();
}

// Front and back side by side, 1600 x 800.
export async function placementPicture(o: Order, d: Design, v: Variant): Promise<Buffer | null> {
  try {
    const prints = printsOf(o, v);
    const [front, back] = await Promise.all([side(o, v, "front", prints), side(o, v, "back", prints)]);
    if (!front || !back) return null;
    const both = await sharp({ create: { width: 2048, height: 1024, channels: 3, background: "#F2F2EF" } })
      .composite([{ input: front, left: 0, top: 0 }, { input: back, left: 1024, top: 0 }])
      .png()
      .toBuffer();
    // sharp resizes before it composites, so shrink in a second step
    return sharp(both).resize(1600, 800).jpeg({ quality: 86 }).toBuffer();
  } catch (e) {
    console.error("placement picture", d.id, (e as Error).message);
    return null;
  }
}
