import { useId, type ReactNode } from "react";
import type { Product, Variant } from "../../shared/types";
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

// Garment silhouettes on a 300 x 300 board.
export const GARMENT = {
  hoodie: {
    body: "M100 52 C120 44 180 44 200 52 L246 72 C260 78 268 90 272 106 L291 194 C293 204 287 211 277 213 L261 216 C252 217 246 212 244 204 L232 146 L234 282 C234 290 228 296 220 296 L80 296 C72 296 66 290 66 282 L68 146 L56 204 C54 212 48 217 39 216 L23 213 C13 211 7 204 9 194 L28 106 C32 90 40 78 54 72 Z",
    hood: "M104 58 C104 22 196 22 196 58 C186 80 114 80 104 58 Z",
    opening: "M118 56 C124 84 176 84 182 56",
    details: "M141 74 L140 90 M159 74 L160 90 M104 226 L196 226 L206 272 L94 272 Z M70 284 L230 284 M243 204 L262 200 M57 204 L38 200",
    print: { x: 98, y: 92, w: 104, h: 104 },
    sleeves: "M54 72 L28 106 L9 194 L39 216 L56 204 L68 146 L74 96 Z M246 72 L272 106 L291 194 L261 216 L244 204 L232 146 L226 96 Z",
    hem: { y: 240 },
    backHood: "M102 56 C98 8 202 8 198 56 L192 118 C168 132 132 132 108 118 Z",
    backNeck: "",
  },
  tee: {
    body: "M96 40 C110 36 122 32 129 30 C136 46 164 46 171 30 C178 32 190 36 204 40 L262 64 C270 68 275 75 277 83 L291 124 L249 144 L232 112 L234 282 C234 290 228 296 220 296 L80 296 C72 296 66 290 66 282 L68 112 L51 144 L9 124 L23 83 C25 75 30 68 38 64 Z",
    hood: "",
    opening: "M129 30 C136 50 164 50 171 30",
    details: "M51 144 L60 140 M249 144 L240 140",
    print: { x: 92, y: 64, w: 116, h: 116 },
    sleeves: "M96 40 L38 64 L9 124 L51 144 L68 112 L74 70 Z M204 40 L262 64 L291 124 L249 144 L232 112 L226 70 Z",
    hem: { y: 246 },
    backHood: "",
    backNeck: "M129 30 C140 38 160 38 171 30",
  },
};

function luminance(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
}

const BLANK_NAMES: Record<string, string> = {
  "#F5F5F2": "White", "#1C1D1F": "Black", "#2F4A6B": "Navy", "#7E9A84": "Sage",
  "#EFE8D6": "Cream", "#9A9C9E": "Heather grey", "#5B4466": "Plum", "#D9C6A5": "Sand",
};
export const blankName = (hex: string) => BLANK_NAMES[hex.toUpperCase()] ?? hex;

export const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

// The garment with its artwork: on the chest, repeated down the sleeves, or as
// a band around the hem. side="back" shows the back of the garment.
export function Mockup({ product, variant, label, side = "front" }: { product: Product; variant: Variant; label?: string; side?: "front" | "back" }) {
  const g = GARMENT[product];
  const id = useId().replace(/:/g, "");
  const light = luminance(variant.garmentColor) > 140;
  const line = light ? "rgba(0,0,0,0.14)" : "rgba(255,255,255,0.14)";
  const place = variant.placement ?? "chest";
  const art = svgUrl(variant.svg);
  const tile = 34;
  const back = side === "back";
  const edge = document.documentElement.dataset.theme === "dark" ? "rgba(255,255,255,0.22)" : "rgba(0,0,0,0.08)";
  return (
    <svg role="img" aria-label={label ?? `${productLabel(product)}, ${t(back ? "back" : "front")}: ${t(variant.name)}`} viewBox="0 0 300 300" style={{ width: "100%", height: "auto", display: "block", overflow: "visible" }}>
      <defs>
        <linearGradient id={`s${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity={light ? 0 : 0.08} />
          <stop offset="0.55" stopColor="#000" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity={light ? 0.1 : 0.22} />
        </linearGradient>
        <clipPath id={`c${id}`}><path d={g.body} /></clipPath>
        <pattern id={`p${id}`} width={tile} height={tile} patternUnits="userSpaceOnUse">
          <image href={art} width={tile} height={tile} />
        </pattern>
      </defs>
      {g.hood && !back && <path d={g.hood} fill={variant.garmentColor} stroke={edge} strokeWidth="1.5" />}
      <path d={g.body} fill={variant.garmentColor} stroke={edge} strokeWidth="1.5" />
      <g clipPath={`url(#c${id})`}>
        {place === "sleeves" && <path d={g.sleeves} fill={`url(#p${id})`} />}
        {place === "hem" && <rect x="0" y={g.hem.y} width="300" height={300 - g.hem.y} fill={`url(#p${id})`} />}
      </g>
      <path d={g.body} fill={`url(#s${id})`} />
      {back ? (
        <>
          {g.backHood && <path d={g.backHood} fill={variant.garmentColor} stroke="rgba(0,0,0,0.1)" strokeWidth="1.5" />}
          {g.backHood && <path d={g.backHood} fill={light ? "rgba(0,0,0,0.05)" : "rgba(0,0,0,0.18)"} />}
          {g.backNeck && <path d={g.backNeck} fill="none" stroke={line} strokeWidth="4" strokeLinecap="round" />}
        </>
      ) : (
        <>
          <path d={g.opening} fill="none" stroke={line} strokeWidth="5" strokeLinecap="round" />
          <path d={g.details} fill="none" stroke={line} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          {place === "chest" && <image href={art} x={g.print.x} y={g.print.y} width={g.print.w} height={g.print.h} preserveAspectRatio="xMidYMid meet" />}
        </>
      )}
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
