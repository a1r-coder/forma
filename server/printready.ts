// Makes a painted picture ready to print, the way a print designer would before
// sending it to the shop. No AI here, just image work:
//  1. Cut out the flat background the picture was painted on (pure black or white),
//     with soft edges, so no faint square shows on the fabric.
//  2. Trim the empty space and centre the artwork on a square canvas.
//  3. Enlarge it to print size (3600 px, about 30 cm at 300 dpi) and sharpen it.
//  4. Check the colours against the garment: how much of the artwork would
//     disappear into the fabric.
// The print file becomes /art/<id>-print.png and the app's copy /art/<id>.webp,
// both with transparency.
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { ART_DIR } from "./paint.ts";

const PRINT_PX = 3600;
const MARGIN = 0.035; // empty border around the artwork, as a share of the side
const CUT = 46; // a pixel this close to the background colour (0-255, any channel) is background
const SOFT = 120; // between CUT and SOFT, an edge pixel is partly see-through

export type PrintCheck = {
  cutout: boolean; // background removed
  coverage: number; // share of the square the artwork covers, 0-1
  lowContrast: number; // share of the artwork too close in colour to the garment, 0-1
};

const lum = (r: number, g: number, b: number) => 0.299 * r + 0.587 * g + 0.114 * b;
const hexRgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};

export function printFile(appPath: string) {
  const id = path.basename(appPath).replace(/\.webp$/, "");
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  for (const ext of ["png", "jpg", "webp"]) {
    const file = path.join(ART_DIR, `${id}-print.${ext}`);
    if (fs.existsSync(file)) return { id, file };
  }
  return null;
}

export async function makePrintReady(appPath: string, garment: string): Promise<PrintCheck> {
  const found = printFile(appPath);
  if (!found) throw new Error("print file missing");
  const { data, info } = await sharp(found.file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  if (W < 64 || H < 64) throw new Error("picture too small");
  const px = data; // RGBA

  // The background colour: the average of the four corners (it should be pure black or white).
  const corner = (x: number, y: number) => {
    const i = (y * W + x) * 4;
    return [px[i], px[i + 1], px[i + 2]];
  };
  const cs = [corner(2, 2), corner(W - 3, 2), corner(2, H - 3), corner(W - 3, H - 3)];
  const bg = [0, 1, 2].map((c) => Math.round(cs.reduce((s, v) => s + v[c], 0) / 4));
  const dist = (i: number) => Math.max(Math.abs(px[i] - bg[0]), Math.abs(px[i + 1] - bg[1]), Math.abs(px[i + 2] - bg[2]));

  // Flood fill from the edges through background-coloured pixels.
  const isBg = new Uint8Array(W * H);
  const stack: number[] = [];
  const seed = (p: number) => {
    if (!isBg[p] && dist(p * 4) < CUT) (isBg[p] = 1), stack.push(p);
  };
  for (let x = 0; x < W; x++) seed(x), seed((H - 1) * W + x);
  for (let y = 0; y < H; y++) seed(y * W), seed(y * W + W - 1);
  const edgeHits = stack.length / (2 * (W + H));
  while (stack.length) {
    const p = stack.pop()!;
    const x = p % W, y = (p / W) | 0;
    if (x > 0) seed(p - 1);
    if (x < W - 1) seed(p + 1);
    if (y > 0) seed(p - W);
    if (y < H - 1) seed(p + W);
  }

  // Not painted on a flat background (most of the border isn't background): leave it as it is.
  const cutout = edgeHits > 0.6;
  let minX = W, minY = H, maxX = -1, maxY = -1;
  const [gr, gg, gb] = hexRgb(garment);
  const gl = lum(gr, gg, gb);
  let ink = 0, faint = 0;
  for (let p = 0; p < W * H; p++) {
    const i = p * 4;
    if (cutout && isBg[p]) {
      px[i + 3] = 0;
      continue;
    }
    if (cutout) {
      // Soft edge: a pixel next to the background that is still close to its colour
      // becomes partly see-through, and its colour is cleaned of the background.
      const x = p % W, y = (p / W) | 0;
      const nearBg = (x > 0 && isBg[p - 1]) || (x < W - 1 && isBg[p + 1]) || (y > 0 && isBg[p - W]) || (y < H - 1 && isBg[p + W]);
      const d = dist(i);
      if (nearBg && d < SOFT) {
        const a = Math.max(0.08, (d - CUT) / (SOFT - CUT));
        for (let c = 0; c < 3; c++) px[i + c] = Math.max(0, Math.min(255, Math.round(bg[c] + (px[i + c] - bg[c]) / a)));
        px[i + 3] = Math.round(a * 255);
      }
    }
    if (px[i + 3] > 24) {
      const x = p % W, y = (p / W) | 0;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      ink++;
      if (Math.abs(lum(px[i], px[i + 1], px[i + 2]) - gl) < 32) faint++;
    }
  }
  if (maxX < 0) throw new Error("empty picture");

  // Trim, centre on a square with a small margin, enlarge to print size and sharpen.
  const bw = maxX - minX + 1, bh = maxY - minY + 1;
  const side = Math.round(Math.max(bw, bh) / (1 - 2 * MARGIN));
  const cropped = await sharp(px, { raw: { width: W, height: H, channels: 4 } })
    .extract({ left: minX, top: minY, width: bw, height: bh })
    .png()
    .toBuffer();
  const square = await sharp({ create: { width: side, height: side, channels: 4, background: cutout ? { r: 0, g: 0, b: 0, alpha: 0 } : { r: bg[0], g: bg[1], b: bg[2], alpha: 1 } } })
    .composite([{ input: cropped, left: Math.round((side - bw) / 2), top: Math.round((side - bh) / 2) }])
    .png()
    .toBuffer();
  const print = await sharp(square).resize(PRINT_PX, PRINT_PX, { kernel: "lanczos3" }).sharpen({ sigma: 0.8, m1: 0.6, m2: 1.4 }).png({ compressionLevel: 8 }).toBuffer();

  const out = path.join(ART_DIR, `${found.id}-print.png`);
  fs.writeFileSync(out, print);
  if (found.file !== out) fs.rmSync(found.file, { force: true });
  await sharp(print).resize(900, 900).webp({ quality: 86, alphaQuality: 90 }).toFile(path.join(ART_DIR, `${found.id}.webp`));

  return { cutout, coverage: (bw * bh) / (side * side), lowContrast: ink ? faint / ink : 0 };
}

// What the artwork looks like on the garment colour, for the critic to look at.
export async function onGarment(appPath: string, garment: string, size = 768) {
  const found = printFile(appPath);
  if (!found) throw new Error("print file missing");
  const [r, g, b] = hexRgb(garment);
  const art = await sharp(found.file).resize(Math.round(size * 0.86), Math.round(size * 0.86), { fit: "inside" }).png().toBuffer();
  return sharp({ create: { width: size, height: size, channels: 3, background: { r, g, b } } })
    .composite([{ input: art, gravity: "centre" }])
    .jpeg({ quality: 84 })
    .toBuffer();
}
