import React, { useEffect, useRef, useState } from "react";
import { Icon } from "./ui";
import { haptic } from "./tg";
import { t } from "./i18n";

/* ---------- toasts: a small pill that drops in under the status bar ---------- */
type ToastMsg = { id: number; text: string; kind: "warn" | "ok" };
let push: ((t: ToastMsg) => void) | null = null;
let tid = 1;

export function toast(text: string, kind: ToastMsg["kind"] = "warn") {
  haptic(kind === "warn" ? "error" : "success");
  push?.({ id: tid++, text, kind });
}

export function Toaster() {
  const [t, setT] = useState<(ToastMsg & { out?: boolean }) | null>(null);
  useEffect(() => {
    push = (m) => setT(m);
    return () => {
      push = null;
    };
  }, []);
  useEffect(() => {
    if (!t || t.out) return;
    const a = setTimeout(() => setT((c) => (c && c.id === t.id ? { ...c, out: true } : c)), 2200);
    const b = setTimeout(() => setT((c) => (c && c.id === t.id ? null : c)), 2600);
    return () => (clearTimeout(a), clearTimeout(b));
  }, [t]);
  if (!t) return null;
  return (
    <div className={`toast ${t.out ? "out" : ""}`} role="status" aria-live="polite" key={t.id}>
      {t.kind === "warn" ? (
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#E2432C" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4 2.5 20h19Z" /><path d="M12 10v4M12 17h.01" /></svg>
      ) : (
        <Icon name="check" size={18} stroke={2.4} />
      )}
      {t.text}
    </div>
  );
}

/* ---------- bottom sheet: slides up, tap outside or swipe down to close ---------- */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: string; children: React.ReactNode }) {
  const [shown, setShown] = useState(open);
  const [closing, setClosing] = useState(false);
  const [drag, setDrag] = useState(0);
  const from = useRef<number | null>(null);
  useEffect(() => {
    if (open) {
      setShown(true);
      setClosing(false);
      setDrag(0);
    } else if (shown) {
      setClosing(true);
      const t = setTimeout(() => (setShown(false), setClosing(false)), 260);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  if (!shown) return null;
  const end = () => {
    if (from.current === null) return;
    from.current = null;
    if (drag > 90) onClose();
    else setDrag(0);
  };
  return (
    <>
      <button className={`scrim ${closing ? "out" : ""}`} aria-label={t("Close")} onClick={onClose} />
      <div
        className={`sheet ${closing ? "out" : ""}`}
        role="dialog"
        aria-label={title}
        style={drag ? { transform: `translateY(${drag}px)`, transition: "none" } : undefined}
      >
        <div
          className="grab-zone"
          onTouchStart={(e) => (from.current = e.touches[0].clientY)}
          onTouchMove={(e) => from.current !== null && setDrag(Math.max(0, e.touches[0].clientY - from.current))}
          onTouchEnd={end}
          onTouchCancel={end}
        >
          <span className="grabber" aria-hidden="true" />
          {title && (
            <div className="row" style={{ justifyContent: "center", position: "relative", minHeight: 36 }}>
              <span className="title">{title}</span>
              <button className="circle" aria-label={t("Close")} onClick={onClose} style={{ position: "absolute", right: 0, width: 36, height: 36 }}><Icon name="close" size={16} stroke={2.2} /></button>
            </div>
          )}
        </div>
        {children}
      </div>
    </>
  );
}
