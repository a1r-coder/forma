// Painted artwork through the Higgsfield API, used only when someone asks for a
// painting, photo or other non-vector picture. The finished image is copied to
// DATA_DIR/art (Higgsfield's own links expire) and served from /art/<file>.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import sharp from "sharp";
import { config } from "./config.ts";

const API = process.env.HF_API_BASE || "https://api.higgsfield.ai"; // HF_API_BASE: only for local tests
const MODEL = "higgsfield-ai/soul/v2/standard";
export const ART_DIR = path.join(config.dataDir, "art");

// "id:secret", from HF_CREDENTIALS or from HF_API_KEY_ID and HF_API_KEY_SECRET.
const credentials = () =>
  process.env.HF_CREDENTIALS?.trim() ||
  (process.env.HF_API_KEY_ID && process.env.HF_API_KEY_SECRET ? `${process.env.HF_API_KEY_ID}:${process.env.HF_API_KEY_SECRET}` : "");

export const paintingOn = () => credentials().includes(":");

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function hf(url: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Key ${credentials()}`, "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Higgsfield ${res.status}: ${JSON.stringify(body).slice(0, 200)}`);
  return body as { status?: string; request_id?: string; status_url?: string; images?: { url: string }[]; error?: string };
}

// Checks the key without painting anything: Higgsfield's estimate endpoint is free.
// Logged on start, so a missing or wrong key shows up in the server log.
export async function checkPainting() {
  if (!paintingOn()) return console.warn("Painted designs are off: HF_CREDENTIALS is not set.");
  try {
    const res = await fetch(`${API}/estimate/${MODEL}`, {
      method: "POST",
      headers: { Authorization: `Key ${credentials()}`, "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: "test", aspect_ratio: "1:1", resolution: "1080p", batch_size: 1 }),
    });
    const body = await res.text();
    if (res.ok) console.log(`Higgsfield key works. One painted image costs: ${body.slice(0, 120)}`);
    else console.error(`Higgsfield key check failed (${res.status}): ${body.slice(0, 200)}`);
  } catch (e) {
    console.error("Higgsfield key check failed:", (e as Error).message);
  }
}

// Paints one square picture and returns its app path, e.g. /art/3f2a….png.
// signal: when the person presses Stop, the job is cancelled at Higgsfield (refunded
// there while it is still queued) and no more status checks are made.
export async function paint(prompt: string, timeoutMs = 150_000, signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted();
  const job = await hf(`${API}/${MODEL}`, {
    method: "POST",
    headers: { "Idempotency-Key": crypto.randomUUID() },
    body: JSON.stringify({ prompt, aspect_ratio: "1:1", resolution: "1080p", batch_size: 1 }),
    signal,
  });
  const statusUrl = job.status_url ?? `${API}/requests/${job.request_id}/status`;
  const cancel = () => void hf(`${API}/requests/${job.request_id}/cancel`, { method: "POST" }).catch(() => undefined);
  signal?.addEventListener("abort", cancel, { once: true });
  const until = Date.now() + timeoutMs;
  let wait = 2000;
  for (;;) {
    await sleep(wait + Math.random() * 500);
    signal?.throwIfAborted();
    wait = Math.min(wait * 1.5, 8000);
    const s = await hf(statusUrl);
    if (s.status === "completed" && s.images?.[0]?.url) return save(s.images[0].url);
    if (s.status === "failed" || s.status === "nsfw" || s.status === "canceled") throw new Error(`Higgsfield ${s.status}${s.error ? `: ${s.error}` : ""}`);
    if (Date.now() > until) throw new Error("Higgsfield took too long");
  }
}

// Keeps the full picture for printing and a small copy for showing in the app:
// /art/<id>.webp is what the app loads, /art/<id>.<png|jpg|webp> next to it prints.
async function save(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not download the painting (${res.status})`);
  const type = res.headers.get("content-type") ?? "";
  const ext = type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg";
  const id = crypto.randomUUID();
  const data = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(ART_DIR, { recursive: true });
  fs.writeFileSync(path.join(ART_DIR, `${id}-print.${ext}`), data);
  await sharp(data).resize(900, 900, { fit: "inside" }).webp({ quality: 84 }).toFile(path.join(ART_DIR, `${id}.webp`));
  return `/art/${id}.webp`;
}

// Painted designs that ship in the catalog live with the app: /catalog/<name>.webp,
// printed from /catalog/<name>-print.jpg beside it.
const CATALOG_DIRS = [path.resolve("dist/web/catalog"), path.resolve("web/public/catalog")];

// The full-size print file behind a painted design's picture, for the print shop.
export function artFile(appPath: string) {
  if (appPath.startsWith("/catalog/")) {
    const name = path.basename(appPath).replace(/\.webp$/, "");
    if (!/^[a-z0-9-]+$/.test(name)) return null;
    for (const dir of CATALOG_DIRS) {
      const file = path.join(dir, `${name}-print.jpg`);
      if (fs.existsSync(file)) return file;
    }
    return null;
  }
  const id = path.basename(appPath).replace(/\.webp$/, "");
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  for (const ext of ["png", "jpg", "webp"]) {
    const file = path.join(ART_DIR, `${id}-print.${ext}`);
    if (fs.existsSync(file)) return file;
  }
  return null;
}

// The person's own picture (PNG, JPG or WebP), uploaded from their phone. Kept in
// full for printing and as a small WebP for the app, transparency included.
export class UploadError extends Error {}
export async function saveUpload(data: Buffer) {
  let meta: Awaited<ReturnType<ReturnType<typeof sharp>["metadata"]>>;
  try {
    meta = await sharp(data, { limitInputPixels: 80_000_000 }).metadata();
  } catch {
    throw new UploadError("That file isn't a picture we can print. Use a PNG or JPG.");
  }
  const ext = meta.format === "png" ? "png" : meta.format === "jpeg" ? "jpg" : meta.format === "webp" ? "webp" : null;
  if (!ext) throw new UploadError("That file isn't a picture we can print. Use a PNG or JPG.");
  if (Math.min(meta.width ?? 0, meta.height ?? 0) < 300) throw new UploadError("This picture is too small to print well. Use one at least 300 pixels wide.");
  const id = crypto.randomUUID();
  fs.mkdirSync(ART_DIR, { recursive: true });
  // .rotate() applies the phone's orientation, so the print is the right way up
  const print = await sharp(data).rotate().toBuffer();
  fs.writeFileSync(path.join(ART_DIR, `${id}-print.${ext}`), print);
  await sharp(print).resize(900, 900, { fit: "inside" }).webp({ quality: 86, alphaQuality: 90 }).toFile(path.join(ART_DIR, `${id}.webp`));
  return { image: `/art/${id}.webp`, width: meta.width!, height: meta.height!, alpha: !!meta.hasAlpha };
}
