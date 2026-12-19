// Where a design can be printed on each garment, measured on the 1024 x 1024
// product photos (about 10 px per cm on both garments). Each spot has a default
// position and size, an area the print must stay inside, and size limits that
// suit DTF printing at that spot.
import type { Product, PrintSpot, Side, SpotId, Variant } from "./types.ts";

export const PX_PER_CM = 10;

export interface SpotDef {
  id: SpotId;
  side: Side;
  label: string; // English; the app translates it
  def: { x: number; y: number; w: number }; // centre and width, photo px
  area: { x0: number; y0: number; x1: number; y1: number }; // the print stays inside
  minCm: number;
  maxCm: number;
}

// Order shown in the editor.
export const SPOT_ORDER: SpotId[] = ["chest", "pocket", "back", "neck", "sleeveL", "sleeveR"];

const SPOTS: Record<Product, Record<SpotId, SpotDef>> = {
  tee: {
    chest: { id: "chest", side: "front", label: "Chest", def: { x: 512, y: 355, w: 280 }, area: { x0: 286, y0: 150, x1: 738, y1: 930 }, minCm: 8, maxCm: 30 },
    pocket: { id: "pocket", side: "front", label: "Left chest", def: { x: 628, y: 268, w: 90 }, area: { x0: 540, y0: 180, x1: 730, y1: 420 }, minCm: 5, maxCm: 11 },
    sleeveL: { id: "sleeveL", side: "front", label: "Right sleeve", def: { x: 176, y: 300, w: 80 }, area: { x0: 96, y0: 190, x1: 252, y1: 420 }, minCm: 4, maxCm: 10 },
    sleeveR: { id: "sleeveR", side: "front", label: "Left sleeve", def: { x: 848, y: 300, w: 80 }, area: { x0: 772, y0: 190, x1: 928, y1: 420 }, minCm: 4, maxCm: 10 },
    back: { id: "back", side: "back", label: "Back", def: { x: 512, y: 360, w: 300 }, area: { x0: 280, y0: 150, x1: 744, y1: 930 }, minCm: 8, maxCm: 30 },
    neck: { id: "neck", side: "back", label: "Below the collar", def: { x: 512, y: 150, w: 80 }, area: { x0: 420, y0: 100, x1: 604, y1: 280 }, minCm: 4, maxCm: 12 },
  },
  hoodie: {
    chest: { id: "chest", side: "front", label: "Chest", def: { x: 512, y: 428, w: 220 }, area: { x0: 262, y0: 250, x1: 762, y1: 600 }, minCm: 8, maxCm: 30 },
    pocket: { id: "pocket", side: "front", label: "Left chest", def: { x: 640, y: 330, w: 90 }, area: { x0: 560, y0: 250, x1: 760, y1: 460 }, minCm: 5, maxCm: 11 },
    sleeveL: { id: "sleeveL", side: "front", label: "Right sleeve", def: { x: 190, y: 470, w: 80 }, area: { x0: 128, y0: 300, x1: 252, y1: 760 }, minCm: 4, maxCm: 10 },
    sleeveR: { id: "sleeveR", side: "front", label: "Left sleeve", def: { x: 834, y: 470, w: 80 }, area: { x0: 772, y0: 300, x1: 896, y1: 760 }, minCm: 4, maxCm: 10 },
    back: { id: "back", side: "back", label: "Back", def: { x: 512, y: 560, w: 320 }, area: { x0: 262, y0: 300, x1: 762, y1: 880 }, minCm: 8, maxCm: 30 },
    neck: { id: "neck", side: "back", label: "Below the hood", def: { x: 512, y: 345, w: 80 }, area: { x0: 420, y0: 300, x1: 604, y1: 440 }, minCm: 4, maxCm: 12 },
  },
};

// Where the collar seam sits on each photo, to tell the shop how far down a print goes.
const COLLAR: Record<Product, Record<Side, number>> = {
  tee: { front: 104, back: 76 },
  hoodie: { front: 190, back: 300 },
};

export const spotDef = (product: Product, id: SpotId) => SPOTS[product][id];
export const spotsOn = (product: Product, side: Side) => SPOT_ORDER.map((id) => SPOTS[product][id]).filter((s) => s.side === side);

// Keep a print inside its spot and within its size limits.
export function clampPrint(product: Product, p: PrintSpot): PrintSpot {
  const s = SPOTS[product][p.spot];
  const maxW = Math.min(s.maxCm * PX_PER_CM, s.area.x1 - s.area.x0, s.area.y1 - s.area.y0);
  const w = Math.max(s.minCm * PX_PER_CM, Math.min(maxW, p.w));
  const half = w / 2;
  const x = Math.max(s.area.x0 + half, Math.min(s.area.x1 - half, p.x));
  const y = Math.max(s.area.y0 + half, Math.min(s.area.y1 - half, p.y));
  return { spot: p.spot, x: Math.round(x), y: Math.round(y), w: Math.round(w) };
}

export const newPrint = (product: Product, id: SpotId): PrintSpot => clampPrint(product, { spot: id, ...SPOTS[product][id].def });

// Chest designs start on the chest; sleeve and hem patterns start with no extra spots.
export const defaultPrints = (product: Product, v: Pick<Variant, "placement">): PrintSpot[] =>
  !v.placement || v.placement === "chest" ? [newPrint(product, "chest")] : [];

export const cm = (px: number) => Math.round((px / PX_PER_CM) * 2) / 2; // to the nearest half centimetre

// For the print shop: "Back · 30 × 30 cm · top edge 9 cm below the collar · centred".
export function describePrint(product: Product, p: PrintSpot) {
  const s = SPOTS[product][p.spot];
  const top = p.y - p.w / 2;
  const below = Math.max(0, cm(top - COLLAR[product][s.side]));
  const off = cm(p.x - 512);
  const across = Math.abs(off) < 1 ? "centred" : `${Math.abs(off)} cm to the ${off > 0 ? (s.side === "front" ? "wearer's left" : "wearer's right") : s.side === "front" ? "wearer's right" : "wearer's left"}`;
  const sleeve = p.spot === "sleeveL" || p.spot === "sleeveR";
  return `${s.label} · ${cm(p.w)} × ${cm(p.w)} cm · ${sleeve ? "centred on the sleeve" : `top edge ${below} cm below the collar · ${across}`}`;
}
