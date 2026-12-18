import type { ReactNode } from "react";
import type { Product, Variant } from "../../shared/types";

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

const HOOD = "M95 40 Q150 12 205 40 L250 70 L290 190 L262 202 L230 130 L232 292 L68 292 L70 130 L38 202 L10 190 L50 70 Z";
const TEE = "M90 40 L128 30 Q150 52 172 30 L210 40 L280 88 L252 132 L220 112 L222 290 L78 290 L80 112 L48 132 L20 88 Z";

function shade(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const lum = 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return lum > 140 ? "rgba(0,0,0,0.16)" : "rgba(255,255,255,0.16)";
}

export const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

// The garment with the artwork placed in the chest print area.
export function Mockup({ product, variant, label }: { product: Product; variant: Variant; label?: string }) {
  const line = shade(variant.garmentColor);
  return (
    <svg role="img" aria-label={label ?? `${product === "hoodie" ? "Hoodie" : "T-shirt"}: ${variant.name}`} viewBox="0 0 300 300" style={{ width: "100%", height: "auto", display: "block" }}>
      <path d={product === "hoodie" ? HOOD : TEE} fill={variant.garmentColor} stroke="rgba(0,0,0,0.08)" strokeWidth="1.5" />
      <image href={svgUrl(variant.svg)} x={product === "hoodie" ? 106 : 104} y={product === "hoodie" ? 92 : 78} width={product === "hoodie" ? 88 : 92} height={product === "hoodie" ? 88 : 92} preserveAspectRatio="xMidYMid meet" />
      {product === "hoodie" ? (
        <>
          <path d="M110 40 Q150 92 190 40" fill="none" stroke={line} strokeWidth="5" />
          <path d="M108 228 L192 228 L200 272 L100 272 Z" fill="none" stroke={line} strokeWidth="3" />
        </>
      ) : (
        <path d="M128 30 Q150 52 172 30" fill="none" stroke={line} strokeWidth="4" />
      )}
    </svg>
  );
}

export const bgFor = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  // light blanks (white, cream) need a darker card so the garment stays visible
  if (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 200) return "#E6E3DC";
  const mix = (c: number) => Math.round(c + (243 - c) * 0.78);
  return `rgb(${mix(n >> 16)}, ${mix((n >> 8) & 255)}, ${mix(n & 255)})`;
};
