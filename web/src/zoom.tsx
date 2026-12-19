import React, { useEffect, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Icon, Mockup, bgFor, svgUrl } from "./ui";
import { haptic } from "./tg";
import { lang } from "./i18n";
import type { PrintSpot, Product, Variant } from "../../shared/types";

// Full-screen look at a design: pinch with two fingers to zoom in, drag to move
// around, double-tap to jump in or back out. Shows it on the garment or the
// artwork alone (the PNG or vector file that gets printed).

const WORDS: Record<string, Record<string, string>> = {
  "On the garment": { ru: "На одежде", uz: "Kiyimda" },
  "Design only": { ru: "Только дизайн", uz: "Faqat dizayn" },
  Front: { ru: "Спереди", uz: "Old" },
  Back: { ru: "Сзади", uz: "Orqa" },
  Close: { ru: "Закрыть", uz: "Yopish" },
  "Pinch to zoom": { ru: "Раздвиньте пальцы, чтобы приблизить", uz: "Yaqinlashtirish uchun ikki barmoqni yoying" },
  "Zoom in": { ru: "Приблизить", uz: "Kattalashtirish" },
  "Pinch to zoom in": { ru: "Раздвиньте пальцы, чтобы приблизить", uz: "Yaqinlashtirish uchun ikki barmoqni yoying" },
  "Zoom out": { ru: "Отдалить", uz: "Kichiklashtirish" },
};
const w = (s: string) => WORDS[s]?.[lang] ?? s;
export const zt = w;

const MAX = 5;

const CSS = `
.zoomview { position: fixed; inset: 0; z-index: 120; animation: zin .22s ease both; }
.zoomview.out { animation: zout .22s ease both; }
@keyframes zin { from { opacity: 0; transform: scale(.97); } }
@keyframes zout { to { opacity: 0; transform: scale(.97); } }
.zoombox { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; overflow: hidden; touch-action: none; user-select: none; -webkit-user-select: none; cursor: zoom-in; }
.zoominner { transform-origin: center center; }
.zoombar { position: absolute; left: 12px; right: 12px; z-index: 2; }
.glasschip.zoombar { right: auto; }
.zoomhint { position: absolute; left: 50%; bottom: calc(var(--bottom, 0px) + 74px); transform: translateX(-50%); padding: 8px 14px; border-radius: 999px; background: rgba(0,0,0,.6); color: #fff; font-size: 13px; font-weight: 600; white-space: nowrap; pointer-events: none; transition: opacity .4s ease; }
.zoomhint.gone { opacity: 0; }
`;

// Pinch, drag, double-tap and mouse-wheel zoom for whatever is inside.
export function usePinch(onZoom?: (scale: number) => void) {
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const st = useRef({ s: 1, x: 0, y: 0 });
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const start = useRef<{ s: number; x: number; y: number; d: number; mx: number; my: number } | null>(null);
  const lastTap = useRef(0);

  const apply = (smooth = false) => {
    const el = inner.current;
    if (!el) return;
    el.style.transition = smooth ? "transform .28s cubic-bezier(.2,.8,.2,1)" : "none";
    el.style.transform = `translate(${st.current.x}px, ${st.current.y}px) scale(${st.current.s})`;
    onZoom?.(st.current.s);
  };
  // keep the picture covering the screen: no panning past its edges
  const clamp = () => {
    const b = box.current?.getBoundingClientRect();
    if (!b) return;
    const c = st.current;
    c.s = Math.min(MAX, Math.max(1, c.s));
    const mx = ((c.s - 1) * b.width) / 2, my = ((c.s - 1) * b.height) / 2;
    c.x = Math.min(mx, Math.max(-mx, c.x));
    c.y = Math.min(my, Math.max(-my, c.y));
  };
  // zoom to scale s, keeping the screen point (px, py) under the finger
  const zoomAt = (s: number, px: number, py: number, smooth: boolean) => {
    const b = box.current!.getBoundingClientRect();
    const cx = px - b.left - b.width / 2, cy = py - b.top - b.height / 2;
    const c = st.current;
    const k = Math.min(MAX, Math.max(1, s)) / c.s;
    c.x = cx - (cx - c.x) * k;
    c.y = cy - (cy - c.y) * k;
    c.s *= k;
    clamp();
    apply(smooth);
  };
  const reset = () => ((st.current = { s: 1, x: 0, y: 0 }), apply(true));

  const handlers = {
    onPointerDown: (e: React.PointerEvent) => {
      try {
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
      } catch {
        /* not a live pointer */
      }
      pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.current.size === 2) {
        const [a, b] = [...pts.current.values()];
        start.current = { ...st.current, d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
      } else if (pts.current.size === 1) {
        const now = Date.now();
        if (now - lastTap.current < 280) {
          haptic();
          st.current.s > 1.05 ? reset() : zoomAt(2.5, e.clientX, e.clientY, true);
          lastTap.current = 0;
        } else lastTap.current = now;
        start.current = { ...st.current, d: 0, mx: e.clientX, my: e.clientY };
      }
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (!pts.current.has(e.pointerId) || !start.current) return;
      pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const s0 = start.current;
      if (pts.current.size >= 2) {
        const [a, b] = [...pts.current.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        // scale about the starting midpoint, then follow the fingers as they move
        st.current = { s: s0.s, x: s0.x + (mx - s0.mx), y: s0.y + (my - s0.my) };
        zoomAt((s0.s * d) / s0.d, mx, my, false);
      } else if (st.current.s > 1) {
        st.current.x = s0.x + (e.clientX - s0.mx);
        st.current.y = s0.y + (e.clientY - s0.my);
        clamp();
        apply();
      }
    },
    onPointerUp: (e: React.PointerEvent) => {
      pts.current.delete(e.pointerId);
      if (pts.current.size === 1) {
        const [p] = [...pts.current.values()];
        start.current = { ...st.current, d: 0, mx: p.x, my: p.y };
      } else if (!pts.current.size) {
        start.current = null;
        if (st.current.s < 1.05) reset();
      }
    },
    onWheel: (e: React.WheelEvent) => zoomAt(st.current.s * Math.exp(-e.deltaY / 300), e.clientX, e.clientY, false),
  };
  return { box, inner, handlers: { ...handlers, onPointerCancel: handlers.onPointerUp }, reset, zoomIn: () => { const b = box.current!.getBoundingClientRect(); zoomAt(st.current.s > 1.05 ? 1 : 2.5, b.left + b.width / 2, b.top + b.height / 2, true); } };
}

type Props = { product: Product; variant: Variant; side?: "front" | "back"; prints?: PrintSpot[] };

function Viewer({ product, variant, side: side0 = "front", prints, onClose }: Props & { onClose: () => void }) {
  const [mode, setMode] = useState<"garment" | "art">("garment");
  const [side, setSide] = useState(side0);
  const [zoomed, setZoomed] = useState(false);
  const [hint, setHint] = useState(true);
  const [out, setOut] = useState(false);
  const z = usePinch((s) => {
    setZoomed(s > 1.05);
    if (s > 1.05) setHint(false);
  });
  const close = () => (haptic(), setOut(true), setTimeout(onClose, 220));
  useEffect(() => {
    const tm = setTimeout(() => setHint(false), 2600);
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    addEventListener("keydown", key);
    return () => (clearTimeout(tm), removeEventListener("keydown", key));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => z.reset(), [mode, side]); // eslint-disable-line react-hooks/exhaustive-deps

  const art = variant.image ?? svgUrl(variant.svg);
  const seg = (on: boolean): React.CSSProperties => ({ height: 36, padding: "0 14px", borderRadius: 999, border: "none", background: on ? "var(--ink)" : "transparent", color: on ? "var(--bg)" : "var(--ink)", fontWeight: 600, fontSize: 13, cursor: "pointer" });
  return (
    <div className={`zoomview${out ? " out" : ""}`} role="dialog" aria-modal="true" style={{ background: bgFor(variant.garmentColor) }}>
      <div ref={z.box} className="zoombox" {...z.handlers}>
        <div ref={z.inner} className="zoominner">
          {mode === "garment" ? (
            <div style={{ width: "min(100vw, 82vh)" }}><Mockup product={product} variant={variant} side={side} prints={prints} /></div>
          ) : (
            <img src={art} alt="" draggable={false} style={{ width: "min(88vw, 70vh)", height: "auto", display: "block", borderRadius: 12 }} />
          )}
        </div>
      </div>
      <div className="row between zoombar" style={{ top: "calc(var(--top, 0px) + 10px)" }}>
        <button className="circle" aria-label={w("Close")} onClick={close}><Icon name="close" size={20} /></button>
        <div className="glasschip row" style={{ padding: 4, gap: 0 }}>
          <button aria-pressed={mode === "garment"} style={seg(mode === "garment")} onClick={() => (haptic(), setMode("garment"))}>{w("On the garment")}</button>
          <button aria-pressed={mode === "art"} style={seg(mode === "art")} onClick={() => (haptic(), setMode("art"))}>{w("Design only")}</button>
        </div>
        <button className="circle" aria-label={w(zoomed ? "Zoom out" : "Zoom in")} onClick={() => (haptic(), z.zoomIn())}>{zoomed ? <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4M8 11h6" /></svg> : <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4M8 11h6M11 8v6" /></svg>}</button>
      </div>
      {mode === "garment" && (
        <div className="glasschip row zoombar" style={{ bottom: "calc(var(--bottom, 0px) + 18px)", left: "50%", transform: "translateX(-50%)", padding: 4, gap: 0 }}>
          {(["front", "back"] as const).map((x) => (
            <button key={x} aria-pressed={side === x} style={seg(side === x)} onClick={() => (haptic(), setSide(x))}>{w(x === "front" ? "Front" : "Back")}</button>
          ))}
        </div>
      )}
      <div className={`zoomhint${hint ? "" : " gone"}`} aria-hidden="true">{w("Pinch to zoom")}</div>
    </div>
  );
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;
export function openZoom(p: Props) {
  haptic();
  if (!host) {
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.appendChild(style);
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  }
  root!.render(<Viewer key={Date.now()} {...p} onClose={() => root!.render(<></>)} />);
}
