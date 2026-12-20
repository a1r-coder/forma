// "Place it": put the design where you want it on the garment before you order.
// Pick spots (chest, left chest, back, below the collar, sleeves), drag the print,
// resize it with a pinch, a corner handle or the slider. Sizes show in cm.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Design, PrintSpot, Side, SpotId, Variant } from "../../shared/types";
import { SPOT_ORDER, clampPrint, cm, defaultPrints, newPrint, spotDef, PX_PER_CM } from "../../shared/spots";
import { Icon, Mockup, bgFor, svgUrl, paintBlend } from "./ui";
import { haptic } from "./tg";
import { lang, t } from "./i18n";
import type { Nav } from "./screens";

// Words used only here and on the Make screen.
const W: Record<string, [ru: string, uz: string]> = {
  "Place it": ["Разместите", "Joylashtiring"],
  "Done": ["Готово", "Tayyor"],
  "Front": ["Перед", "Old"],
  "Back side": ["Спина", "Orqa"],
  "Chest": ["Грудь", "Ko'krak"],
  "Left chest": ["Слева на груди", "Ko'krak chapda"],
  "Back": ["Спина", "Orqa"],
  "Below the collar": ["Под воротником", "Yoqa ostida"],
  "Below the hood": ["Под капюшоном", "Kapyushon ostida"],
  "Right sleeve": ["Правый рукав", "O'ng yeng"],
  "Left sleeve": ["Левый рукав", "Chap yeng"],
  "Size": ["Размер", "O'lcham"],
  "Centre": ["По центру", "Markazga"],
  "Remove": ["Убрать", "Olib tashlash"],
  "Add at least one spot": ["Добавьте хотя бы одно место", "Kamida bitta joy qo'shing"],
  "Tap a spot to add your design there. Drag to move it, pinch or use the slider to resize.": [
    "Нажмите на место, чтобы добавить туда дизайн. Перетаскивайте, чтобы сдвинуть, а щипком или ползунком меняйте размер.",
    "Dizaynni qo'shish uchun joyni bosing. Surish uchun torting, o'lchamni chimdib yoki slayder bilan o'zgartiring.",
  ],
  "Where it's printed": ["Где печатать", "Qayerga bosiladi"],
  "Place on the garment": ["Разместить на одежде", "Kiyimda joylashtirish"],
  "Edit placement": ["Изменить размещение", "Joylashuvni o'zgartirish"],
  "{n} spots": ["Мест: {n}", "{n} ta joy"],
  "1 spot": ["1 место", "1 ta joy"],
  "Pattern: {where}": ["Узор: {where}", "Naqsh: {where}"],
  "both sleeves": ["оба рукава", "ikkala yeng"],
  "hem band": ["по низу", "etak bo'ylab"],
  "{w} × {w} cm": ["{w} × {w} см", "{w} × {w} sm"],
  "Spots": ["Места", "Joylar"],
};
export function tp(s: string, vars?: Record<string, string | number>) {
  let out = lang === "en" ? s : (W[s]?.[lang === "ru" ? 0 : 1] ?? s);
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(String(v));
  return out;
}

// Placements live here while the person moves between Make and the editor.
const store = new Map<string, PrintSpot[]>();
const listeners = new Set<() => void>();
const keyOf = (d: Design, v: Variant) => `${d.id}:${v.key}`;
function setPrints(d: Design, v: Variant, p: PrintSpot[]) {
  store.set(keyOf(d, v), p);
  listeners.forEach((l) => l());
}
export function usePrints(d: Design, v: Variant): PrintSpot[] {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => store.get(keyOf(d, v)) ?? (store.set(keyOf(d, v), defaultPrints(d.product, v)), store.get(keyOf(d, v))!),
  );
}

// "Add to the back" on the order screen: the design goes on the back at its usual size.
export function addSpot(d: Design, v: Variant, prints: PrintSpot[], id: SpotId) {
  if (prints.some((p) => p.spot === id)) return;
  setPrints(d, v, [...prints, newPrint(d.product, id)]);
}

// "Chest 28 cm · Back 30 cm"
export function printsSummary(d: Design, v: Variant, prints: PrintSpot[]) {
  const parts = prints.map((p) => `${tp(spotDef(d.product, p.spot).label)} ${cm(p.w)} ${lang === "en" ? "cm" : lang === "ru" ? "см" : "sm"}`);
  if (v.placement === "sleeves" || v.placement === "hem") parts.unshift(tp("Pattern: {where}", { where: tp(v.placement === "sleeves" ? "both sleeves" : "hem band") }));
  return parts.join(" · ");
}

export function Placer({ nav, design, variant }: { nav: Nav; design: Design; variant: Variant["key"] }) {
  const v = design.variants.find((x) => x.key === variant) ?? design.variants[0];
  const saved = usePrints(design, v);
  const [prints, setLocal] = useState<PrintSpot[]>(saved);
  const [sel, setSel] = useState<SpotId | null>(saved[0]?.spot ?? null);
  const [side, setSide] = useState<Side>(saved[0] ? spotDef(design.product, saved[0].spot).side : "front");
  const [live, setLive] = useState<PrintSpot | null>(null); // the print being dragged, drawn on the overlay
  const svg = useRef<SVGSVGElement>(null);
  const art = v.image ?? svgUrl(v.svg);
  const pattern = v.placement === "sleeves" || v.placement === "hem";
  const product = design.product;

  const selPrint = prints.find((p) => p.spot === sel) ?? null;
  const update = (p: PrintSpot) => setLocal((all) => all.map((x) => (x.spot === p.spot ? clampPrint(product, p) : x)));

  function toggle(id: SpotId) {
    haptic();
    const s = spotDef(product, id);
    setSide(s.side);
    if (prints.some((p) => p.spot === id)) {
      setSel(id);
      return;
    }
    setLocal((all) => [...all, newPrint(product, id)]);
    setSel(id);
  }
  function remove(id: SpotId) {
    haptic();
    setLocal((all) => all.filter((p) => p.spot !== id));
    setSel(null);
  }
  function done() {
    setPrints(design, v, prints);
    haptic("success");
    nav.back();
  }

  // Dragging, the corner handle and pinch, in garment-photo coordinates.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ mode: "move" | "resize" | "pinch"; start: PrintSpot; from: { x: number; y: number }; dist?: number } | null>(null);
  const toPhoto = (cx: number, cy: number) => {
    const m = svg.current?.getScreenCTM();
    if (!m) return { x: cx, y: cy };
    const pt = new DOMPoint(cx, cy).matrixTransform(m.inverse());
    return { x: pt.x, y: pt.y };
  };
  const capture = (e: React.PointerEvent) => {
    try {
      (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    } catch {
      /* the pointer is already gone; the gesture still works without capture */
    }
  };
  const dist = () => {
    const [a, b] = [...pointers.current.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  function down(e: React.PointerEvent, p: PrintSpot, mode: "move" | "resize") {
    e.stopPropagation();
    capture(e);
    pointers.current.set(e.pointerId, toPhoto(e.clientX, e.clientY));
    setSel(p.spot);
    if (pointers.current.size === 2) gesture.current = { mode: "pinch", start: live ?? p, from: { x: 0, y: 0 }, dist: dist() };
    else gesture.current = { mode, start: p, from: toPhoto(e.clientX, e.clientY) };
    setLive(p);
  }
  // A second finger anywhere on the garment turns a drag into a pinch; a tap on empty space deselects.
  function background(e: React.PointerEvent) {
    const g = gesture.current;
    if (g && pointers.current.size === 1) {
      capture(e);
      pointers.current.set(e.pointerId, toPhoto(e.clientX, e.clientY));
      gesture.current = { mode: "pinch", start: live ?? g.start, from: { x: 0, y: 0 }, dist: dist() };
      return;
    }
    setSel(null);
  }
  function move(e: React.PointerEvent) {
    const g = gesture.current;
    if (!g || !pointers.current.has(e.pointerId)) return;
    const at = toPhoto(e.clientX, e.clientY);
    pointers.current.set(e.pointerId, at);
    let next: PrintSpot;
    if (g.mode === "pinch" && pointers.current.size >= 2) next = { ...g.start, w: g.start.w * (dist() / (g.dist || 1)) };
    else if (g.mode === "resize") next = { ...g.start, w: g.start.w + Math.max(at.x - g.from.x, at.y - g.from.y) * 2 };
    else {
      next = { ...g.start, x: g.start.x + at.x - g.from.x, y: g.start.y + at.y - g.from.y };
      // snap to the middle of the garment
      if (Math.abs(next.x - 512) < 8 && !next.spot.startsWith("sleeve")) next.x = 512;
    }
    setLive(clampPrint(product, next));
  }
  function up(e: React.PointerEvent) {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size > 0 && gesture.current?.mode === "pinch") return;
    if (live) update(live);
    gesture.current = null;
    setLive(null);
  }

  // Keyboard: arrows move the selected print, +/- resize it.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!selPrint || (e.target as HTMLElement).tagName === "INPUT") return;
      const step = e.shiftKey ? 20 : 5;
      const d: Record<string, Partial<PrintSpot>> = {
        ArrowLeft: { x: selPrint.x - step }, ArrowRight: { x: selPrint.x + step }, ArrowUp: { y: selPrint.y - step }, ArrowDown: { y: selPrint.y + step },
        "+": { w: selPrint.w + PX_PER_CM }, "=": { w: selPrint.w + PX_PER_CM }, "-": { w: selPrint.w - PX_PER_CM },
      };
      if (d[e.key]) (e.preventDefault(), update({ ...selPrint, ...d[e.key] }));
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  const shown = prints.map((p) => (live && p.spot === live.spot ? live : p));
  const onSide = shown.filter((p) => spotDef(product, p.spot).side === side);
  const still = prints.filter((p) => !(live && p.spot === live.spot)); // the mockup draws these; the dragged one is drawn on top
  const selDef = sel ? spotDef(product, sel) : null;
  const canFinish = prints.length > 0 || pattern;
  const unit = (w: number) => tp("{w} × {w} cm", { w: cm(w) });

  return (
    <div className="screen col" style={{ minHeight: "100%", background: bgFor(v.garmentColor), paddingBottom: "calc(var(--bottom) + 16px)", userSelect: "none" }}>
      <div className="row between">
        <button className="circle" aria-label={t("Back")} onClick={nav.back}><Icon name="back" size={20} stroke={2} /></button>
        <span className="title">{tp("Place it")}</span>
        <button className="btn" style={{ height: 44, padding: "0 18px", fontSize: 15 }} disabled={!canFinish} onClick={done}>{tp("Done")}</button>
      </div>

      <div style={{ position: "relative", margin: "8px auto 0", width: "min(92vw, 420px)", touchAction: "none" }}>
        <Mockup product={product} variant={v} side={side} prints={still} />
        {/* the interactive layer: spot areas, the dragged print, frames and handles */}
        <svg ref={svg} viewBox="0 0 1024 1024" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", overflow: "visible" }}
          onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerDown={background}>
          {selDef && selDef.side === side && (
            <rect x={selDef.area.x0} y={selDef.area.y0} width={selDef.area.x1 - selDef.area.x0} height={selDef.area.y1 - selDef.area.y0} rx="12"
              fill="none" stroke="#2F5BFF" strokeOpacity=".55" strokeWidth="3" strokeDasharray="14 10" />
          )}
          {live && spotDef(product, live.spot).side === side && (
            <image href={art} x={live.x - live.w / 2} y={live.y - live.w / 2} width={live.w} height={live.w} preserveAspectRatio="xMidYMid meet" style={v.image ? { mixBlendMode: paintBlend(v.garmentColor) } : undefined} />
          )}
          {onSide.map((p) => {
            const on = p.spot === sel;
            const x = p.x - p.w / 2, y = p.y - p.w / 2;
            return (
              <g key={p.spot}>
                <rect x={x} y={y} width={p.w} height={p.w} fill="transparent" stroke={on ? "#2F5BFF" : "rgba(128,128,128,.6)"} strokeWidth={on ? 4 : 2} strokeDasharray={on ? undefined : "8 8"}
                  style={{ cursor: "move" }} onPointerDown={(e) => down(e, p, "move")}
                  role="button" aria-label={`${tp(spotDef(product, p.spot).label)}, ${unit(p.w)}`} />
                {on && (
                  <>
                    <circle cx={x + p.w} cy={y + p.w} r="26" fill="#2F5BFF" stroke="#fff" strokeWidth="6" style={{ cursor: "nwse-resize" }} onPointerDown={(e) => down(e, p, "resize")} />
                    <g transform={`translate(${p.x}, ${y - 30})`} pointerEvents="none">
                      <rect x="-90" y="-30" width="180" height="44" rx="22" fill="#0E0F10" />
                      <text x="0" y="0" textAnchor="middle" fill="#fff" fontSize="26" fontWeight="600" fontFamily="Inter, sans-serif">{unit(p.w)}</text>
                    </g>
                  </>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      <div className="glasschip row" style={{ alignSelf: "center", padding: 4, gap: 0, marginTop: 4 }}>
        {(["front", "back"] as const).map((x) => (
          <button key={x} aria-pressed={side === x} onClick={() => (haptic(), setSide(x), setSel(null))} style={{ height: 36, padding: "0 16px", borderRadius: 999, border: "none", background: side === x ? "var(--ink)" : "transparent", color: side === x ? "var(--bg)" : "var(--ink)", fontWeight: 600, fontSize: 13, cursor: "pointer" }}>{x === "front" ? tp("Front") : tp("Back side")}</button>
        ))}
      </div>

      <div className="col" style={{ gap: 10, marginTop: 16 }}>
        <span className="label" style={{ padding: "0 6px" }}>{tp("Spots")}</span>
        <div className="chips" role="group" aria-label={tp("Spots")} style={{ margin: "0 -12px", padding: "0 12px" }}>
          {SPOT_ORDER.map((id) => {
            const on = prints.some((p) => p.spot === id);
            return (
              <button key={id} className={`pill ${sel === id ? "on" : ""}`} aria-pressed={on} onClick={() => toggle(id)} style={{ gap: 6 }}>
                {on ? <Icon name="check" size={15} stroke={2.4} /> : <Icon name="plus" size={15} stroke={2.2} />}
                {tp(spotDef(product, id).label)}
              </button>
            );
          })}
        </div>
        {selPrint ? (
          <div className="card col" style={{ gap: 12 }}>
            <div className="row between">
              <span style={{ fontWeight: 600 }}>{tp(spotDef(product, selPrint.spot).label)}</span>
              <span className="muted small">{unit(selPrint.w)}</span>
            </div>
            <label className="row" style={{ gap: 12 }}>
              <span className="small muted" style={{ width: 56 }}>{tp("Size")}</span>
              <input type="range" className="grow" aria-label={tp("Size")}
                min={spotDef(product, selPrint.spot).minCm} max={spotDef(product, selPrint.spot).maxCm} step={0.5} value={cm(selPrint.w)}
                onChange={(e) => update({ ...selPrint, w: Number(e.target.value) * PX_PER_CM })} />
            </label>
            <div className="row" style={{ gap: 8 }}>
              <button className="pill" onClick={() => (haptic(), update({ ...selPrint, x: selPrint.spot.startsWith("sleeve") ? spotDef(product, selPrint.spot).def.x : 512, y: spotDef(product, selPrint.spot).def.y }))}>{tp("Centre")}</button>
              <button className="pill" onClick={() => remove(selPrint.spot)} style={{ color: "#C2372B" }}>{tp("Remove")}</button>
            </div>
          </div>
        ) : (
          <p className="small muted" style={{ margin: 0, padding: "0 6px" }}>{canFinish ? tp("Tap a spot to add your design there. Drag to move it, pinch or use the slider to resize.") : tp("Add at least one spot")}</p>
        )}
      </div>
    </div>
  );
}
