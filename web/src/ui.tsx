import { useId, type ReactNode } from "react";
import type { Product, Variant, PrintSpot } from "../../shared/types";
import { spotDef } from "../../shared/spots";
import { t, productLabel } from "./i18n";

const P: Record<string, ReactNode> = {
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  bookmark: <path d="M6 4h12v17l-6-4-6 4Z" />,
  home: <path d="M4 11 12 4l8 7v9h-5v-6H9v6H4Z" />,
  grid: (
    <>
      <rect x="4" y="4" width="7" height="7" rx="1.5" />
      <rect x="13" y="4" width="7" height="7" rx="1.5" />
      <rect x="4" y="13" width="7" height="7" rx="1.5" />
      <rect x="13" y="13" width="7" height="7" rx="1.5" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  down: <path d="m6 9 6 6 6-6" />,
  up: <path d="M12 19V5M5 12l7-7 7 7" />,
  back: <path d="M15 5 8 12l7 7" />,
  chev: <path d="m9 6 6 6-6 6" />,
  check: <path d="M20 6 9 17l-5-5" />,
  // the AI mark: one big sparkle and a small one
  ai: (
    <>
      <path d="M10 3.5c.6 4.6 2.4 6.4 7 7-4.6.6-6.4 2.4-7 7-.6-4.6-2.4-6.4-7-7 4.6-.6 6.4-2.4 7-7Z" />
      <path className="ai-twinkle" d="M18.5 2.5c.25 1.7.8 2.25 2.5 2.5-1.7.25-2.25.8-2.5 2.5-.25-1.7-.8-2.25-2.5-2.5 1.7-.25 2.25-.8 2.5-2.5Z" />
    </>
  ),
  copy: (
    <>
      <rect x="8" y="8" width="12" height="12" rx="2.5" />
      <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
    </>
  ),
  upload: (
    <>
      <path d="M12 16V4M7 9l5-5 5 5" />
      <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
    </>
  ),
  share: (
    <>
      <path d="M12 3v13M7 8l5-5 5 5" />
      <path d="M5 13v7h14v-7" />
    </>
  ),
  remix: (
    <>
      <path d="M4 7h11l-3-3M20 17H9l3 3" />
      <path d="M4 7v3M20 17v-3" />
    </>
  ),
  box: (
    <>
      <path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5Z" />
      <path d="M3 7.5 12 12l9-4.5M12 12v9" />
    </>
  ),
  spark: <path d="M12 3c.5 4.5 2 6.5 6.5 7-4.5.5-6 2.5-6.5 7-.5-4.5-2-6.5-6.5-7C10 9.5 11.5 7.5 12 3Z" />,
  brush: (
    <>
      <path d="M14 4l6 6-8 8H6v-6Z" />
      <path d="M12 6l6 6" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </>
  ),
};

export function Icon({ name, size = 22, stroke = 1.8 }: { name: keyof typeof P | string; size?: number; stroke?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
      {P[name]}
    </svg>
  );
}

const TEE_P = "M8.6 3.4c.6 1.5 1.9 2.4 3.4 2.4s2.8-.9 3.4-2.4l4.4 2c.4.2.6.6.5 1l-.9 3.4c-.1.5-.6.8-1.1.7l-1.8-.4V19c0 .6-.4 1-1 1H8.5c-.6 0-1-.4-1-1v-8.9l-1.8.4c-.5.1-1-.2-1.1-.7l-.9-3.4c-.1-.4.1-.8.5-1z";
const TILES = { tee: ["#FF7A5C", "#E2432C"], hoodie: ["#5C86FF", "#2650F0"] } as const;

export function Badge({ kind }: { kind: Product }) {
  const [hi, lo] = TILES[kind];
  return (
    <span className="badge" style={{ background: `linear-gradient(155deg, ${hi}, ${lo})`, boxShadow: `inset 0 1px 1px rgba(255,255,255,.45), 0 3px 8px -3px ${lo}` }}>
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24">
        {kind === "tee" ? (
          <>
            <path d={TEE_P} fill="#fff" />
            <path d="M10 4.6c.5.7 1.2 1.1 2 1.1s1.5-.4 2-1.1" fill="none" stroke={lo} strokeWidth="1.1" strokeLinecap="round" />
          </>
        ) : (
          <>
            <path d="M9.2 3.1C9.8 2.4 10.8 2 12 2s2.2.4 2.8 1.1l4.3 2.2c.4.2.7.6.8 1l1.5 7c.1.5-.2.9-.7 1l-1.6.4c-.4.1-.8-.1-1-.5L17.2 11v8c0 .6-.4 1-1 1H7.8c-.6 0-1-.4-1-1v-8l-.9 3.2c-.2.4-.6.6-1 .5l-1.6-.4c-.5-.1-.8-.5-.7-1l1.5-7c.1-.4.4-.8.8-1Z" fill="#fff" />
            <path d="M9.7 3.6c.2 2 1.1 3.6 2.3 3.6s2.1-1.6 2.3-3.6" fill="none" stroke={lo} strokeWidth="1.1" strokeLinecap="round" />
            <path d="M9.3 14.6h5.4l.5 3H8.8Z" fill="none" stroke={lo} strokeWidth="1" />
          </>
        )}
      </svg>
    </span>
  );
}

// Real blank garments: product photos (white blanks, stored as grey shading maps)
// on a 1024 x 1024 board. The blank colour is laid under the photo and the photo
// multiplies over it, so folds and seams stay; the print sits under the shading
// and is nudged along the folds, so it looks printed on the fabric.
export const PHOTO = {
  tee: {
    front: "/garments/tee-front.webp",
    back: "/garments/tee-back.webp",
    print: { x: 372, y: 215, w: 280, h: 280 },
    sleeves: "M300 120 L268 480 L30 480 L30 120 Z M724 120 L756 480 L994 480 L994 120 Z",
    hem: "M0 840 H1024 V1024 H0 Z",
  },
  hoodie: {
    front: "/garments/hoodie-front.webp",
    back: "/garments/hoodie-back.webp",
    print: { x: 402, y: 318, w: 220, h: 220 },
    sleeves: "M318 230 L294 1024 L0 1024 L0 230 Z M706 230 L730 1024 L1024 1024 L1024 230 Z",
    hem: "M282 872 H742 V1024 H282 Z",
  },
} as const;
export const PRINT_TILE = 120;

// Painted artwork fills its whole square, so it gets a slightly bigger print area,
// and it blends into the fabric: its background (painted in the blank's colour)
// disappears, lighter on dark blanks and darker on light ones.
export function printBox(product: Product, painted: boolean) {
  const b = PHOTO[product].print;
  if (!painted) return b;
  const grow = 1.18, w = b.w * grow, h = b.h * grow;
  return { x: b.x - (w - b.w) / 2, y: b.y - (h - b.h) / 2 + 6, w, h };
}
export const paintBlend = (hex: string) => (luminance(hex) < 128 ? "lighten" : "multiply");

export function luminance(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
}
// Dark blanks: lift the base a little and deepen the shading, so folds still read.
export function blankBase(hex: string) {
  const dark = luminance(hex) < 90;
  if (!dark) return { base: hex, dark };
  const n = parseInt(hex.slice(1), 16);
  const lift = (c: number) => Math.round(c + (255 - c) * 0.1);
  const h = (c: number) => lift(c).toString(16).padStart(2, "0");
  return { base: `#${h(n >> 16)}${h((n >> 8) & 255)}${h(n & 255)}`, dark };
}

const BLANK_NAMES: Record<string, string> = {
  "#F5F5F2": "White", "#1C1D1F": "Black", "#2F4A6B": "Navy", "#7E9A84": "Sage",
  "#EFE8D6": "Cream", "#9A9C9E": "Heather grey", "#5B4466": "Plum", "#D9C6A5": "Sand",
};
export const blankName = (hex: string) => BLANK_NAMES[hex.toUpperCase()] ?? hex;

export const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

// The garment with its artwork: on the chest, repeated down the sleeves, or as
// a band around the hem. side="back" shows the back of the garment.
// prints: where the person placed the design (chest, back, sleeves…). Without it the
// design sits where it was drawn for: the chest, sleeves or hem.
export function Mockup({ product, variant, label, side = "front", prints }: { product: Product; variant: Variant; label?: string; side?: "front" | "back"; prints?: PrintSpot[] }) {
  const g = PHOTO[product];
  const id = useId().replace(/:/g, "");
  const place = variant.placement ?? "chest";
  const art = variant.image ?? svgUrl(variant.svg);
  const back = side === "back";
  const photo = back ? g.back : g.front;
  const { base, dark } = blankBase(variant.garmentColor);
  const full = { x: 0, y: 0, width: 1024, height: 1024 };
  return (
    <svg role="img" aria-label={label ?? `${productLabel(product)}, ${t(back ? "back" : "front")}: ${t(variant.name)}`} viewBox="0 0 1024 1024" style={{ width: "100%", height: "auto", display: "block", overflow: "visible", filter: "drop-shadow(0 10px 14px rgba(0,0,0,.14))" }}>
      <defs>
        <mask id={`m${id}`} style={{ maskType: "alpha" }} maskUnits="userSpaceOnUse" {...full}>
          <image href={photo} {...full} />
        </mask>
        {/* the print bends with the folds: shading pushes it a few pixels */}
        <filter id={`d${id}`} filterUnits="userSpaceOnUse" {...full} colorInterpolationFilters="sRGB">
          <feImage href={photo} {...full} result="map" preserveAspectRatio="none" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale="18" xChannelSelector="R" yChannelSelector="G" />
        </filter>
        {dark && (
          <filter id={`g${id}`} colorInterpolationFilters="sRGB">
            <feComponentTransfer><feFuncR type="gamma" exponent="2.4" /><feFuncG type="gamma" exponent="2.4" /><feFuncB type="gamma" exponent="2.4" /></feComponentTransfer>
          </filter>
        )}
        <clipPath id={`s${id}`}><path d={g.sleeves} /></clipPath>
        <clipPath id={`h${id}`}><path d={g.hem} /></clipPath>
        <pattern id={`p${id}`} width={PRINT_TILE} height={PRINT_TILE} patternUnits="userSpaceOnUse">
          <image href={art} width={PRINT_TILE} height={PRINT_TILE} />
        </pattern>
      </defs>
      <g mask={`url(#m${id})`} style={{ isolation: "isolate" }}>
        <rect {...full} fill={base} />
        <g filter={`url(#d${id})`}>
          {!prints && place === "chest" && !back && !variant.image && <image href={art} x={g.print.x} y={g.print.y} width={g.print.w} height={g.print.h} preserveAspectRatio="xMidYMid meet" />}
          {prints && !variant.image && prints.filter((p) => spotDef(product, p.spot).side === side).map((p) => <image key={p.spot} href={art} x={p.x - p.w / 2} y={p.y - p.w / 2} width={p.w} height={p.w} preserveAspectRatio="xMidYMid meet" />)}
          {place === "sleeves" && <rect {...full} fill={`url(#p${id})`} clipPath={`url(#s${id})`} />}
          {place === "hem" && <rect {...full} fill={`url(#p${id})`} clipPath={`url(#h${id})`} />}
        </g>
        {/* painted art blends with the fabric itself, so it sits outside the group above */}
        {prints && variant.image && prints.filter((p) => spotDef(product, p.spot).side === side).map((p) => <image key={p.spot} href={art} x={p.x - p.w / 2} y={p.y - p.w / 2} width={p.w} height={p.w} preserveAspectRatio="xMidYMid meet" filter={`url(#d${id})`} style={{ mixBlendMode: variant.own || variant.cutout ? "normal" : paintBlend(variant.garmentColor) }} />)}
        {!prints && place === "chest" && !back && variant.image && ((b) => <image href={art} x={b.x} y={b.y} width={b.w} height={b.h} preserveAspectRatio="xMidYMid meet" filter={`url(#d${id})`} style={{ mixBlendMode: variant.own || variant.cutout ? "normal" : paintBlend(variant.garmentColor) }} />)(printBox(product, true))}
        <image href={photo} {...full} style={{ mixBlendMode: "multiply" }} filter={dark ? `url(#g${id})` : undefined} />
      </g>
    </svg>
  );
}

export const placementLabel = (p?: Variant["placement"]) => (p === "sleeves" ? "both sleeves" : p === "hem" ? "hem band" : "chest");

export const bgFor = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  if (document.documentElement.dataset.theme === "dark") {
    // dark cards: a deep tint of the garment colour, lifted so dark garments stay visible
    // deep card with a faint tint of the garment, never a mid grey
    const mixD = (c: number) => Math.round(30 + (c - 30) * 0.1);
    return `rgb(${mixD(n >> 16)}, ${mixD((n >> 8) & 255)}, ${mixD(n & 255)})`;
  }
  // light blanks (white, cream) need a darker card so the garment stays visible
  if (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 200) return "#E6E3DC";
  const mix = (c: number) => Math.round(c + (243 - c) * 0.78);
  return `rgb(${mix(n >> 16)}, ${mix((n >> 8) & 255)}, ${mix(n & 255)})`;
};
