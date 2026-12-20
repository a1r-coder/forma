import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, fmt, ApiError, type OrderWithDesign } from "./api";
import { tg, haptic, shareLink } from "./tg";
import { Icon, Badge, Mockup, bgFor, blankName, placementLabel } from "./ui";
import { usePrints, printsSummary, tp, addSpot } from "./placer";
import { SaveButton, tf } from "./flow";
import type { OrderDraft, ChatWithDesigns, Question } from "./api";
import { SIZES, STATUS_STEPS, type Allowance, type Design, type Placement, type Product, type Size, type Variant } from "../../shared/types";
import { Sheet, toast } from "./overlay";
import { openZoom, zt } from "./zoom";
import { t, lang, setLang, LANGS, WHIMSY, productWord, productLabel } from "./i18n";

export type Route =
  | { name: "feed" }
  | { name: "create"; prompt?: string; product?: Product }
  | { name: "generating"; prompt: string; product: Product; prefs?: Prefs }
  | { name: "takes"; design: Design }
  | { name: "make"; design: Design; variant: Variant["key"] }
  | { name: "order"; id: string }
  | { name: "mine"; tab?: "designs" | "saved" | "orders" }
  | { name: "detail"; design: Design }
  | { name: "search" }
  | { name: "view3d"; design: Design; variant: Variant["key"] }
  | { name: "place"; design: Design; variant: Variant["key"] }
  | { name: "delivery"; design: Design; variant: Variant["key"]; draft: Omit<OrderDraft, "phone" | "address"> }
  | { name: "review"; design: Design; variant: Variant["key"]; draft: OrderDraft }
  | { name: "plan" };

export interface Prefs {
  color?: string;
  placement?: Placement;
  style?: "vector" | "painted"; // vector: clean prints by Claude; painted: Higgsfield paints them
  direction?: string; // the answer to the designer's question
}

export type Rect = { top: number; left: number; width: number; height: number };
export interface Nav {
  present(r: Route): void; // opens from the bottom, like a modal
  go(r: Route, from?: Rect): void; // from: a card to zoom out of
  replace(r: Route): void;
  back(): void;
  root(r: Route): void;
}

const pickVariant = (d: Design) => d.variants.find((v) => v.key === d.chosen) ?? d.variants[0];

const cache = new Map<string, unknown>();
// Screens showing the same data (like the designs left) update together.
const subs = new Map<string, Set<(d: unknown) => void>>();
function keep(key: string, d: unknown) {
  cache.set(key, d);
  subs.get(key)?.forEach((f) => f(d));
}

// Loads data once per key and remembers it, so coming back to a page shows it
// instantly while a fresh copy loads quietly in the background.
function useLoad<T>(key: string, fn: () => Promise<T>) {
  const [data, setData] = useState<T | null>(() => (cache.get(key) as T) ?? null);
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    const f = (d: unknown) => setData(d as T);
    if (!subs.has(key)) subs.set(key, new Set());
    subs.get(key)!.add(f);
    return () => void subs.get(key)!.delete(f);
  }, [key]);
  useEffect(() => {
    let alive = true;
    setError(null);
    fn()
      .then((d) => keep(key, d))
      .catch((e) => alive && !cache.has(key) && setError(e.message));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, n]);
  const refresh = async () => {
    const d = await fn();
    keep(key, d);
    setError(null);
  };
  return { data, error, reload: () => setN((x) => x + 1), refresh };
}

/* ---------- pull to refresh ---------- */
const PULL_TRIGGER = 72;
function Pull({ onRefresh, children }: { onRefresh: () => Promise<unknown>; children: React.ReactNode }) {
  // The finger moves the page and the spinner directly (no React render per frame);
  // state only changes when the refresh starts or ends.
  const [busy, setBusy] = useState(false);
  const from = useRef<number | null>(null);
  const pull = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const arrow = useRef<HTMLSpanElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const scroller = () => box.current?.closest(".scroller") as HTMLElement | null;
  const paint = (y: number, animate: boolean) => {
    pull.current = y;
    const k = Math.min(1, y / PULL_TRIGGER);
    const t = animate ? "transform .3s var(--ease), opacity .2s" : "none";
    if (ring.current) {
      ring.current.style.transition = t;
      ring.current.style.opacity = y > 6 || busy ? "1" : "0";
      ring.current.style.transform = `translate3d(0,${y - 46}px,0) scale(${0.6 + 0.4 * k})`;
    }
    if (arrow.current) arrow.current.style.transform = `rotate(${k * 180}deg)`;
    if (content.current) {
      content.current.style.transition = animate ? "transform .3s var(--ease)" : "none";
      content.current.style.transform = y ? `translate3d(0,${y}px,0)` : "";
    }
  };
  const onStart = (e: React.TouchEvent) => {
    if (busy || (scroller()?.scrollTop ?? 0) > 0) return;
    from.current = e.touches[0].clientY;
  };
  const onMove = (e: React.TouchEvent) => {
    if (from.current === null) return;
    const dy = e.touches[0].clientY - from.current;
    const eased = dy <= 0 ? 0 : Math.min(130, dy * 0.5); // resistance, like iOS
    if (eased >= PULL_TRIGGER && pull.current < PULL_TRIGGER) haptic();
    paint(eased, false);
  };
  const onEnd = async () => {
    if (from.current === null) return;
    from.current = null;
    if (pull.current < PULL_TRIGGER) return paint(0, true);
    setBusy(true);
    paint(56, true);
    try {
      await Promise.all([onRefresh(), new Promise((r) => setTimeout(r, 600))]);
    } finally {
      setBusy(false);
      paint(0, true);
    }
  };
  return (
    <div ref={box} onTouchStart={onStart} onTouchMove={onMove} onTouchEnd={onEnd} onTouchCancel={onEnd} style={{ position: "relative" }}>
      <div ref={ring} aria-hidden={!busy} role={busy ? "status" : undefined} aria-label={busy ? t("Refreshing") : undefined}
        style={{ position: "absolute", left: "50%", top: 0, width: 40, height: 40, marginLeft: -20, borderRadius: 999, display: "flex", alignItems: "center", justifyContent: "center",
          background: "var(--glass)", border: "1px solid var(--nav-border)", boxShadow: "var(--glass-shadow)", color: "var(--ink)", opacity: busy ? 1 : 0, transform: busy ? "translate3d(0,10px,0)" : "translate3d(0,-46px,0) scale(.6)", willChange: "transform" }}>
        {busy ? <span className="spin-ring" /> : <span ref={arrow} style={{ display: "flex" }}><Icon name="up" size={18} stroke={2.2} /></span>}
      </div>
      <div ref={content}>{children}</div>
    </div>
  );
}

/* ---------- bottom nav ---------- */
// Remembered across screens, so the highlight can slide from the tab you came from.
let lastTab: "home" | "mine" = "home";
export function BottomNav({ nav, active, compact = false }: { nav: Nav; active: "home" | "mine"; compact?: boolean }) {
  const [at, setAt] = useState(lastTab);
  useEffect(() => {
    const r = requestAnimationFrame(() => setAt(active));
    lastTab = active;
    return () => cancelAnimationFrame(r);
  }, [active]);
  const tabs = [
    { key: "home" as const, label: t("Home"), icon: "home", go: () => nav.root({ name: "feed" }) },
    { key: "mine" as const, label: t("My designs"), icon: "grid", go: () => nav.root({ name: "mine" }) },
  ];
  return (
    <>
      <nav className={`nav ${compact ? "compact" : ""}`} aria-label={t("Main")}>
        <span className="nav-pill" aria-hidden="true" style={{ transform: compact ? "none" : `translateX(${tabs.findIndex((t) => t.key === at) * 96}px)` }} />
        {tabs.map((t) => (
          <button key={t.key} className={active === t.key ? "on" : ""} aria-current={active === t.key ? "page" : undefined} onClick={t.go}>
            <Icon name={t.icon} stroke={active === t.key ? 2 : 1.8} />{t.label}
          </button>
        ))}
      </nav>
      {/* The AI button: a sparkle that now and then opens into "Generate design" and closes again. */}
      <button className={`fab ${compact ? "compact" : ""}`} aria-label={t("Generate design")} onClick={() => nav.present({ name: "create" })}>
        <span className="fab-icon"><Icon name="ai" size={27} stroke={2} /></span>
        <span className="fab-label" aria-hidden="true">{t("Generate design")}</span>
      </button>
    </>
  );
}

const rectOf = (el: Element): Rect => {
  const r = el.getBoundingClientRect();
  return { top: r.top, left: r.left, width: r.width, height: r.height };
};

function Tile({ d, onOpen, i, by }: { d: Design; onOpen: (from: Rect) => void; i: number; by?: boolean }) {
  const v = pickVariant(d);
  const heights = [236, 200, 250, 210, 262, 216];
  return (
    <button className="tile rise" data-tile={d.id} onClick={(e) => onOpen(rectOf(e.currentTarget))} style={{ height: heights[i % heights.length], background: bgFor(v.garmentColor), animationDelay: `${i * 60}ms` }} aria-label={`${t(v.name)} ${productLabel(d.product)}`}>
      <div style={{ width: "74%", marginBottom: 30 }}><Mockup product={d.product} variant={v} /></div>
      <span className="name glasschip">{t(v.name)}{by && d.author && <span style={{ fontWeight: 500, opacity: 0.7 }}> · {d.author}</span>}</span>
    </button>
  );
}

function Masonry({ items, onOpen, by }: { items: Design[]; onOpen: (d: Design, from: Rect) => void; by?: boolean }) {
  const cols: [Design[], Design[]] = [[], []];
  items.forEach((d, i) => cols[i % 2].push(d));
  return (
    <div className="masonry">
      {cols.map((c, ci) => (
        <div key={ci}>
          {c.map((d, i) => <Tile key={d.id} d={d} i={i * 2 + ci} by={by} onOpen={(from) => onOpen(d, from)} />)}
        </div>
      ))}
    </div>
  );
}

function Basics({ items, onOpen }: { items: Design[]; onOpen: (d: Design) => void }) {
  return (
    <div className="col" style={{ gap: 10 }}>
      <h2 className="label" style={{ margin: "4px 4px 0" }}>{t("Basics · plain, no print")}</h2>
      <div className="row stagger" style={{ gap: 8 }}>
        {items.map((d) => (
          <button key={d.id} className="tile grow" onClick={() => onOpen(d)} style={{ height: 168, background: "var(--soft)", flexDirection: "column", gap: 6 }} aria-label={`${d.product === "hoodie" ? t("Classic hoodie") : t("Classic T-shirt")}, ${t("plain")}`}>
            <div className="row" style={{ gap: 0, width: "88%", justifyContent: "center" }}>
              {d.variants.map((v, i) => (
                <div key={v.key} style={{ width: "40%", marginLeft: i ? "-14%" : 0, position: "relative", zIndex: 3 - i }}><Mockup product={d.product} variant={v} /></div>
              ))}
            </div>
            <span style={{ fontSize: 13, fontWeight: 600 }}>{d.product === "hoodie" ? t("Classic hoodie") : t("Classic T-shirt")}</span>
            <span className="row" style={{ gap: 4 }}>{d.variants.map((v) => <span key={v.key} style={{ width: 10, height: 10, borderRadius: 999, background: v.garmentColor, border: "1px solid rgba(128,128,128,.45)" }} />)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Skeleton() {
  const l = [236, 196, 250], r = [262, 216, 204];
  return (
    <div className="masonry" aria-busy="true" aria-label={t("Loading designs")}>
      {[l, r].map((c, ci) => (
        <div key={ci}>{c.map((h, i) => <div key={i} className="shimmer" style={{ height: h, borderRadius: 22, animationDelay: `${(i * 2 + ci) * 120}ms` }} />)}</div>
      ))}
    </div>
  );
}

const NEEDS_TELEGRAM = "Open Forma from Telegram.";

// A full error state in the same style as the empty states: what happened, what to do.
function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  const cfg = useLoad("public-config", api.publicConfig);
  if (message === t(NEEDS_TELEGRAM)) {
    const bot = cfg.data?.bot;
    return (
      <div className="col rise" style={{ padding: "32px 6px 0", gap: 8 }}>
        <h1 className="h1" style={{ fontSize: 28, letterSpacing: -1 }}>{t("Open Forma in Telegram.")}</h1>
        <p className="muted" style={{ margin: 0, fontSize: 15, lineHeight: 1.5 }}>{t("Designing and ordering happen inside Telegram, so we know who you are and where to deliver.")}</p>
        {bot && <a className="btn" href={`https://t.me/${bot}`} style={{ marginTop: 14, height: 52, alignSelf: "flex-start", fontSize: 15 }}>{t("Open in Telegram")}</a>}
      </div>
    );
  }
  return (
    <div className="col rise" style={{ padding: "32px 6px 0", gap: 8 }}>
      <h1 className="h1" style={{ fontSize: 28, letterSpacing: -1 }}>{t("Couldn't load this.")}</h1>
      <p className="muted" style={{ margin: 0, fontSize: 15, lineHeight: 1.5 }}>{message === t("Something went wrong. Please try again.") ? t("Check your connection and try again.") : message}</p>
      <button className="btn" style={{ marginTop: 14, height: 52, alignSelf: "flex-start", fontSize: 15 }} onClick={onRetry}>{t("Try again")}</button>
    </div>
  );
}

function Empty({ title, text, cta, onCta, children }: { art?: string; title: string; text: string; cta: string; onCta: () => void; children?: React.ReactNode }) {
  return (
    <div className="col rise" style={{ padding: "32px 0 0" }}>
      <div className="col" style={{ gap: 8, padding: "0 6px" }}>
        <h1 className="h1" style={{ fontSize: 30, letterSpacing: -1 }}>{title}</h1>
        <p className="muted" style={{ margin: 0, fontSize: 15, lineHeight: 1.5 }}>{text}</p>
      </div>
      {children}
      <button className="btn" style={{ marginTop: 20, marginLeft: 6, height: 52, alignSelf: "flex-start", fontSize: 15 }} onClick={onCta}>{cta}</button>
    </div>
  );
}

const STAR = (c: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600"><defs><pattern id="p" width="60" height="60" patternUnits="userSpaceOnUse"><rect x="15" y="15" width="30" height="30" fill="${c}"/><rect x="15" y="15" width="30" height="30" fill="${c}" transform="rotate(45 30 30)"/></pattern></defs><rect x="90" y="90" width="420" height="420" rx="30" fill="url(#p)"/></svg>`;
const IKAT = (c: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600"><path d="M300 60 L500 300 L300 540 L100 300 Z" fill="none" stroke="${c}" stroke-width="40"/><path d="M300 200 L385 300 L300 400 L215 300 Z" fill="${c}"/></svg>`;
const NAME = (c: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600"><text x="300" y="330" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-weight="800" font-size="150" letter-spacing="8" fill="${c}">NOMAD</text></svg>`;
const STARTERS: { prompt: string; product: Product; v: Variant }[] = [
  { prompt: "Hoodie with Andalusian star tiles on the chest, sage and cream", product: "hoodie", v: { key: "A", name: "Zellige", description: "", garmentColor: "#7E9A84", inkColors: [], svg: STAR("#EFE8D6") } },
  { prompt: "White tee with a red ikat diamond on the chest", product: "tee", v: { key: "A", name: "Ikat", description: "", garmentColor: "#F5F5F2", inkColors: [], svg: IKAT("#C2372B") } },
  { prompt: "Black team hoodie with our name in bold", product: "hoodie", v: { key: "A", name: "Team", description: "", garmentColor: "#1C1D1F", inkColors: [], svg: NAME("#F4F4F2") } },
];

function Starters({ nav }: { nav: Nav }) {
  return (
    <div className="col stagger" style={{ gap: 8, marginTop: 24 }}>
      {STARTERS.map((st) => (
        <button key={st.prompt} className="card row" style={{ gap: 14, padding: "10px 14px 10px 10px", borderRadius: 20, textAlign: "left", cursor: "pointer", width: "100%" }} onClick={() => nav.present({ name: "create", prompt: t(st.prompt), product: st.product })}>
          <span style={{ width: 64, height: 64, flex: "none", borderRadius: 14, background: bgFor(st.v.garmentColor), display: "flex", alignItems: "center", justifyContent: "center" }}>
            <span style={{ width: 52 }}><Mockup product={st.product} variant={st.v} /></span>
          </span>
          <span className="grow" style={{ fontSize: 15, lineHeight: 1.35 }}>{t(st.prompt)}</span>
          <span style={{ color: "#9a9da1" }}><Icon name="chev" size={18} stroke={2} /></span>
        </button>
      ))}
    </div>
  );
}

const HOW = [
  ["Paid", "Click or Payme, inside Telegram"],
  ["Sent to the print shop", "Straight after you pay"],
  ["Printing", "Same day, in Tashkent"],
  ["Delivered", "The next day, to your door"],
];
function HowOrdersMove() {
  return (
    <div className="col" style={{ gap: 14, margin: "28px 6px 0" }}>
      <span className="label">{t("How an order moves")}</span>
      <ol className="col stagger" style={{ listStyle: "none", margin: 0, padding: 0, gap: 14 }}>
        {HOW.map(([title, d], i) => (
          <li key={title} className="row" style={{ position: "relative", gap: 14, alignItems: "flex-start" }}>
            {i < HOW.length - 1 && <span aria-hidden="true" style={{ position: "absolute", left: 7, top: 22, bottom: -14, width: 2, background: "var(--line)" }} />}
            <span aria-hidden="true" style={{ width: 16, height: 16, marginTop: 3, flex: "none", borderRadius: 999, border: "2px solid #c9cbc5", background: "var(--bg)" }} />
            <div className="col"><span style={{ fontSize: 15, fontWeight: 500 }}>{t(title)}</span><span className="small muted">{t(d)}</span></div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/* ---------- 1. Feed ---------- */
export function Feed({ nav }: { nav: Nav }) {
  const { data, error, reload, refresh } = useLoad("feed", api.feed);
  const [chip, setChip] = useState<"all" | Product>("all");
  const [menu, setMenu] = useState<"closed" | "open" | "closing">("closed");
  const [searching, setSearching] = useState(false);
  const [compact, setCompact] = useState(false);
  const [q, setQ] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const items = useMemo(() => (data?.designs ?? []).filter((d) => chip === "all" || d.product === chip), [data, chip]);
  const basics = useMemo(() => (data?.basics ?? []).filter((d) => chip === "all" || d.product === chip), [data, chip]);
  const community = useMemo(() => (data?.community ?? []).filter((d) => chip === "all" || d.product === chip), [data, chip]);

  // Scrolling down shrinks the top bar and the nav; scrolling up brings them back.
  useEffect(() => {
    const el = root.current?.closest(".scroller") as HTMLElement | null;
    if (!el) return;
    let last = el.scrollTop;
    const onScroll = () => {
      const y = el.scrollTop;
      if (y < 40) setCompact(false);
      else if (y > last + 6) setCompact(true);
      else if (y < last - 6) setCompact(false);
      last = y;
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  // The menu pushes the whole screen to the right, like a native drawer.
  useEffect(() => {
    const layerEl = root.current?.closest(".layer") as HTMLElement | null;
    if (!layerEl) return;
    layerEl.style.transition = "transform .34s cubic-bezier(.2,.8,.2,1)";
    layerEl.style.transform = menu === "open" ? "translateX(300px)" : "";
  }, [menu]);
  const openMenu = () => (haptic(), setMenu("open"));
  const closeMenu = () => {
    setMenu("closing");
    setTimeout(() => setMenu("closed"), 300);
  };

  const startSearch = () => {
    setCompact(false);
    setSearching(true);
    setTimeout(() => input.current?.focus(), 30);
  };
  const cancel = () => {
    setSearching(false);
    setQ("");
    input.current?.blur();
  };
  const small = compact && !searching;
  return (
    <div ref={root}>
      <header className={`topbar ${small ? "compact" : ""}`}>
        <div className={`collapse ${searching ? "gone" : ""}`}>
          <button className="circle" aria-label={t("Open menu")} tabIndex={searching ? -1 : 0} onClick={openMenu}><Icon name="menu" /></button>
        </div>
        <span className="topbar-gap" />
        <label className={`search ${searching ? "active" : ""}`} onClick={() => !searching && startSearch()}>
          <span className="logo search-f" aria-hidden="true">f</span>
          <span className="search-icon" aria-hidden="true"><Icon name="search" size={20} stroke={2} /></span>
          <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>{t("Search designs")}</span>
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => setSearching(true)} placeholder={t("Search designs")} enterKeyHint="search" tabIndex={small ? -1 : 0}
            style={{ flex: 1, minWidth: 0, border: "none", background: "transparent", outline: "none", color: "var(--ink)", padding: 0 }} />
        </label>
        <div className={`collapse ${searching ? "gone" : ""}`}>
          <button className="circle" aria-label={t("My designs")} tabIndex={searching ? -1 : 0} onClick={() => nav.root({ name: "mine", tab: "saved" })}><Icon name="bookmark" size={20} /></button>
        </div>
        <div className={`collapse ${searching ? "" : "gone"}`}>
          <button className="circle" aria-label={t("Close search")} tabIndex={searching ? 0 : -1} onClick={cancel}><Icon name="close" size={20} /></button>
        </div>
      </header>
      <div className="screen" style={{ paddingTop: "calc(var(--top) + 64px)" }}>
        {searching ? (
          <div className="search-in"><SearchBody q={q} setQ={setQ} nav={nav} /></div>
        ) : (
          <div className="search-out">
            <Pull onRefresh={refresh}>
              <div className="chips" style={{ margin: "2px -12px 12px" }}>
                {(["all", "hoodie", "tee"] as const).map((c) => (
                  <button key={c} className={`pill ${chip === c ? "on" : ""}`} aria-pressed={chip === c} onClick={() => setChip(c)}>
                    {t(c === "all" ? "All" : c === "hoodie" ? "Hoodies" : "Tees")}
                  </button>
                ))}
              </div>
              {error && <ErrorState message={error} onRetry={reload} />}
              {!data && !error && <Skeleton />}
              {data && basics.length > 0 && <Basics items={basics} onOpen={(d) => nav.go({ name: "make", design: d, variant: "A" })} />}
              {data && community.length > 0 && <h2 className="label" style={{ margin: "20px 4px 10px" }}>{t("From the community · made on Forma")}</h2>}
              {data && community.length > 0 && <Masonry items={community} by onOpen={(d, from) => nav.go({ name: "detail", design: d }, from)} />}
              {data && items.length > 0 && <h2 className="label" style={{ margin: "20px 4px 10px" }}>{t("Ready to wear · tap to order or remix")}</h2>}
              {data && items.length === 0 && (
                <Empty title={t("Be the first.")} text={t("Pick an idea to start from, or describe your own.")} cta={t("Describe your own")} onCta={() => nav.present({ name: "create" })}><Starters nav={nav} /></Empty>
              )}
              {data && items.length > 0 && <Masonry items={items} onOpen={(d, from) => nav.go({ name: "detail", design: d }, from)} />}
            </Pull>
          </div>
        )}
      </div>
      <div className={`navwrap ${searching ? "hidden" : ""}`}><BottomNav nav={nav} active="home" compact={small} /></div>
      {menu !== "closed" && <Menu nav={nav} onClose={closeMenu} closing={menu === "closing"} />}
    </div>
  );
}

function Menu({ nav, onClose, closing }: { nav: Nav; onClose: () => void; closing: boolean }) {
  const name = tg?.initDataUnsafe?.user?.first_name ?? t("Guest");
  const me = useLoad("me", api.me);
  const go = (r: Route, root = false) => {
    onClose();
    setTimeout(() => (root ? nav.root(r) : r.name === "create" ? nav.present(r) : nav.go(r)), 200);
  };
  return createPortal(
    <>
      <button className={`drawer-catch ${closing ? "out" : ""}`} aria-label={t("Close menu")} onClick={onClose} />
      <aside className={`drawer ${closing ? "out" : ""}`} aria-label={t("Menu")}>
        <div className="logo" style={{ fontSize: 46, letterSpacing: -1, marginBottom: 14 }}>forma</div>
        <button className="item" onClick={() => go({ name: "create", product: "tee" })}><Badge kind="tee" />{t("Design a T-shirt")}</button>
        <button className="item" onClick={() => go({ name: "create", product: "hoodie" })}><Badge kind="hoodie" />{t("Design a hoodie")}</button>
        <hr style={{ border: "none", borderTop: "1px solid var(--line)", margin: "8px 0" }} />
        <button className="item" onClick={() => go({ name: "mine", tab: "designs" }, true)}><span style={{ width: 30, display: "flex", justifyContent: "center" }}><Icon name="grid" /></span>{t("My designs")}</button>
        <button className="item" onClick={() => go({ name: "mine", tab: "orders" }, true)}><span style={{ width: 30, display: "flex", justifyContent: "center" }}><Icon name="box" /></span>{t("Orders")}</button>
        <button className="item" onClick={() => (onClose(), setTimeout(() => nav.present({ name: "plan" }), 200))}><span style={{ width: 30, display: "flex", justifyContent: "center" }}><Icon name="spark" /></span><span className="grow" style={{ whiteSpace: "nowrap" }}>Forma Plus</span>{me.data && <span className="small muted" aria-label={leftLabel(me.data.allowance)} style={{ minWidth: 28, height: 24, padding: "0 8px", borderRadius: 999, background: "var(--soft)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontVariantNumeric: "tabular-nums" }}>{me.data.allowance.left}</span>}</button>
        <div className="row" role="group" aria-label={t("Language")} style={{ gap: 6, marginTop: 14 }}>
          {LANGS.map((l) => (
            <button key={l.key} className={`pill ${lang === l.key ? "on" : ""}`} aria-pressed={lang === l.key} style={{ height: 36, fontSize: 13 }} onClick={() => lang !== l.key && (haptic(), setLang(l.key))}>{l.label}</button>
          ))}
        </div>
        <div style={{ marginTop: "auto", borderTop: "1px solid var(--line)", paddingTop: 16 }} className="row">
          <span style={{ width: 40, height: 40, borderRadius: 999, background: "var(--ink)", color: "var(--on-ink)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 600 }}>{name[0]}</span>
          <div className="col grow">
            <span style={{ fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{name}</span>
            <span className="small muted">{t("via Telegram")}</span>
          </div>
        </div>
      </aside>
    </>,
    document.body,
  );
}

/* ---------- Search ---------- */
function SearchStart({ nav }: { nav: Nav }) {
  const feed = useLoad("feed", api.feed);
  const forYou = (feed.data?.designs ?? []).slice(0, 8);
  const tools: { label: string; kind: Product; go: () => void }[] = [
    { label: t("Design a hoodie"), kind: "hoodie", go: () => nav.present({ name: "create", product: "hoodie" }) },
    { label: t("Design a T-shirt"), kind: "tee", go: () => nav.present({ name: "create", product: "tee" }) },
  ];
  return (
    <div className="col" style={{ gap: 10 }}>
      <span className="label" style={{ margin: "6px 4px 0" }}>{t("Quick start")}</span>
      <div className="chips stagger">
        {tools.map((t) => (
          <button key={t.label} className="pill" style={{ height: 52, padding: "0 16px 0 10px", fontSize: 14, fontWeight: 500, borderRadius: 18 }} onClick={t.go}>
            <Badge kind={t.kind} />{t.label}
          </button>
        ))}
      </div>
      {forYou.length > 0 && (
        <>
          <span className="label" style={{ margin: "14px 4px 0" }}>{t("For you")}</span>
          <Masonry items={forYou} onOpen={(d, from) => nav.go({ name: "detail", design: d }, from)} />
        </>
      )}
    </div>
  );
}

function SearchBody({ q, setQ, nav }: { q: string; setQ: (v: string) => void; nav: Nav }) {
  const [results, setResults] = useState<Design[] | null>(null);
  const [busy, setBusy] = useState(false);
  const term = q.trim();
  useEffect(() => {
    if (!term) return setResults(null);
    setBusy(true);
    const t = setTimeout(() => {
      api.search(term).then(setResults).catch(() => setResults([])).finally(() => setBusy(false));
    }, 250);
    return () => clearTimeout(t);
  }, [term]);
  return (
    <>
      {!term && <SearchStart nav={nav} />}
      {term && results && results.length > 0 && (
        <>
          <p className="label" style={{ margin: "18px 4px 10px" }}>{t(results.length === 1 ? "{n} design" : "{n} designs", { n: results.length })}{busy ? t(" · updating…") : ""}</p>
          <Masonry items={results} onOpen={(d, from) => nav.go({ name: "detail", design: d }, from)} />
        </>
      )}
      {term && results && results.length === 0 && !busy && (
        <div className="col rise" style={{ padding: "32px 0 0" }}>
          <div className="col" style={{ gap: 8, padding: "0 6px" }}>
            <h1 className="h1" style={{ fontSize: 26, letterSpacing: -1 }}>{t("No one has made a \"{term}\" yet.", { term })}</h1>
            <p className="muted" style={{ margin: 0, fontSize: 15, lineHeight: 1.5 }}>{t("Forma can draw it for you: three versions, ready to print.")}</p>
          </div>
          <button className="btn" style={{ marginTop: 20, marginLeft: 6, height: 52, alignSelf: "flex-start", fontSize: 15 }} onClick={() => nav.present({ name: "create", prompt: term })}>{t("Design it")}</button>
          <span className="label" style={{ margin: "36px 6px 10px" }}>{t("Or browse")}</span>
          <div className="row" style={{ flexWrap: "wrap", gap: 6, padding: "0 6px" }}>
            {["Hoodie", "Tee", "Ikat", "Minimal"].map((x) => <button key={x} className="pill" style={{ height: 40, fontSize: 14 }} onClick={() => setQ(x)}>{t(x)}</button>)}
          </div>
        </div>
      )}
    </>
  );
}

export function Search({ nav }: { nav: Nav }) {
  const [q, setQ] = useState("");
  return (
    <div className="screen">
      <div className="row">
        <label className="search active">
          <span className="logo search-f" aria-hidden="true">f</span>
          <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>{t("Search designs")}</span>
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Search designs")} enterKeyHint="search" style={{ flex: 1, minWidth: 0, border: "none", background: "transparent", outline: "none", color: "var(--ink)", padding: 0 }} />
        </label>
        <button className="circle" aria-label={t("Close search")} onClick={nav.back}><Icon name="close" size={20} /></button>
      </div>
      <SearchBody q={q} setQ={setQ} nav={nav} />
    </div>
  );
}

/* ---------- 3. Create ---------- */
const IDEAS = ["Ikat pattern tee in pomegranate red", "Watercolour Registan at golden hour", "Minimal hoodie with my team name"];
const BLANK_COLOURS: { hex: string; name: string }[] = [
  { hex: "#F5F5F2", name: "White" }, { hex: "#1C1D1F", name: "Black" }, { hex: "#2F4A6B", name: "Navy" }, { hex: "#7E9A84", name: "Sage" },
  { hex: "#EFE8D6", name: "Cream" }, { hex: "#9A9C9E", name: "Heather" }, { hex: "#5B4466", name: "Plum" }, { hex: "#D9C6A5", name: "Sand" },
];
const PLACEMENTS: { key: Placement | undefined; label: string; hint: string }[] = [
  { key: undefined, label: "Let Forma choose", hint: "Best fit for the idea" },
  { key: "chest", label: "Chest", hint: "Classic print, about 25 cm" },
  { key: "sleeves", label: "Sleeves", hint: "Pattern down both sleeves" },
  { key: "hem", label: "Hem band", hint: "Pattern around the bottom" },
];

type Msg =
  | { id: number; role: "user"; text: string }
  | { id: number; role: "ai"; status: "asking" | "question" | "working" | "done" | "error"; step: number; design?: Design; error?: string; code?: string; upload?: File; question?: Question; answered?: string; qa?: { q: string; a: string }[]; request: { prompt: string; product: Product; prefs: Prefs } };
let msgId = 1;
const CHAT_STEPS = ["Reading your idea", "Writing the brief", "Drawing 3 versions", "Checking print size and colours"];

// Create is a conversation: your idea is a message, the designs come back as a
// reply in the same thread, and follow-ups refine the last design.
export function Create({ nav, prompt: p0 = "", product: pr0 = "hoodie" }: { nav: Nav; prompt?: string; product?: Product }) {
  const [prompt, setPrompt] = useState(p0);
  const [product, setProduct] = useState<Product>(pr0);
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState(false);
  // Higgsfield AI is the only designer now.
  const [prefs, setPrefs] = useState<Prefs>(() => ({ style: "painted" }));
  const [msgs, setMsgs] = useState<Msg[]>([]);
  // The chat lives on the server: it comes back next time, on any phone.
  const chatId = useRef<string | null>(null);
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const [history, setHistory] = useState(false);
  const chats = useLoad("chats", api.chats);
  const persist = (items: Parameters<typeof api.addChat>[1]) => {
    saving.current = saving.current
      .then(() => api.addChat(chatId.current, items))
      .then((r) => ((chatId.current = r.id), chats.refresh().catch(() => undefined)))
      .catch(() => undefined);
  };
  const openChat = (c: ChatWithDesigns) => {
    chatId.current = c.id;
    setMsgs(
      c.items.map((i): Msg => {
        if (i.role === "user") return { id: msgId++, role: "user", text: i.text };
        const d = i.design;
        return d
          ? { id: msgId++, role: "ai", status: "done", step: CHAT_STEPS.length, design: d, request: { prompt: d.prompt, product: d.product, prefs: {} } }
          : { id: msgId++, role: "ai", status: "error", step: 0, error: t("This design is no longer available."), request: { prompt: "", product, prefs: {} } };
      }),
    );
  };
  const newChat = () => (haptic(), (chatId.current = null), setMsgs([]), setHistory(false));
  // reopen the latest chat, unless this was opened to remix a design
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || !chats.data) return;
    restored.current = true;
    if (!p0 && chats.data[0] && msgs.length === 0) openChat(chats.data[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chats.data]);
  const ref = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const busy = msgs.some((m) => m.role === "ai" && (m.status === "working" || m.status === "asking"));
  // the designer's question waiting for an answer: tap one, type your own, or skip
  const waiting = [...msgs].reverse().find((m): m is Extract<Msg, { role: "ai" }> => m.role === "ai" && m.status === "question");
  const lastDesign = [...msgs].reverse().find((m): m is Extract<Msg, { role: "ai" }> => m.role === "ai" && !!m.design)?.design;
  // an uploaded picture can't be redrawn, so a message after it starts a new design
  const refine = lastDesign && !lastDesign.variants.some((v) => v.own) ? lastDesign : undefined;
  const chatting = msgs.length > 0;
  const me = useLoad("me", api.me);
  const left = me.data?.allowance.left;

  useEffect(() => {
    const t = setTimeout(() => ref.current?.focus(), 350);
    return () => clearTimeout(t);
  }, []);
  // keep the newest message in view, like a chat
  useEffect(() => {
    // scroll the whole thread up past the composer, padding included
    const sc = end.current?.closest(".scroller") as HTMLElement | null;
    if (sc) requestAnimationFrame(() => sc.scrollTo({ top: sc.scrollHeight, behavior: "smooth" }));
  }, [msgs]);

  const update = (id: number, patch: Partial<Extract<Msg, { role: "ai" }>>) =>
    setMsgs((all) => all.map((m) => (m.id === id && m.role === "ai" ? { ...m, ...patch } : m)));

  // The design being drawn now, so Stop can cancel it.
  const current = useRef<{ aiId: number; runId: string; ctl: AbortController } | null>(null);
  const run = (req: { prompt: string; product: Product; prefs: Prefs }, aiId: number) => {
    const timers = [1500, 8000, 45000, 80000].map((t, i) => setTimeout(() => update(aiId, { step: i + 1 }), t));
    const ctl = new AbortController();
    const runId = Math.random().toString(36).slice(2, 12);
    current.current = { aiId, runId, ctl };
    // Exactly one ending per run: the reply, a recovered result, Stop, or an error.
    let settled = false;
    const settle = (f: () => void) => {
      if (settled) return;
      settled = true;
      f();
      timers.forEach(clearTimeout);
      document.removeEventListener("visibilitychange", onVisible);
      if (current.current?.aiId === aiId) current.current = null;
      me.refresh().catch(() => undefined);
    };
    const done = (design: Design) => settle(() => (haptic("success"), update(aiId, { status: "done", design, step: CHAT_STEPS.length }), persist([{ role: "ai", designId: design.id }])));
    const failed = (e: ApiError) => settle(() => (haptic("error"), update(aiId, { status: "error", error: e.message, code: e.code })));
    const stopped = () => settle(() => update(aiId, { status: "error", error: t("Stopped. Nothing was used."), code: "stopped" }));
    // The server keeps designing when the connection drops (phone locked, Telegram in
    // the background), so ask it for the result instead of giving up.
    const check = async () => {
      const r = await api.designRun(runId).catch(() => null);
      if (r?.status === "done") done(r.design);
      else if (r?.status === "error") r.code === "stopped" ? stopped() : failed(new ApiError(t(r.error), r.code));
      return r?.status ?? null;
    };
    const recover = async () => {
      for (let i = 0; i < 80 && !settled && !ctl.signal.aborted; i++) {
        await new Promise((r) => setTimeout(r, 3000));
        const s = await check();
        if (s === "unknown" && i > 3) break; // the server never got it
      }
      if (!settled) ctl.signal.aborted ? stopped() : failed(new ApiError(t("Designing failed. Please try again.")));
    };
    const onVisible = () => document.visibilityState === "visible" && !settled && void check();
    document.addEventListener("visibilitychange", onVisible);
    api.createDesignRun(req.prompt, req.product, req.prefs, runId, ctl.signal)
      .then(done)
      .catch((e) => (ctl.signal.aborted ? stopped() : e instanceof ApiError ? failed(e) : void recover()));
  };
  const stopDrawing = () => {
    const c = current.current;
    if (!c) return;
    haptic();
    c.ctl.abort();
    void api.stopDesign(c.runId).catch(() => undefined); // tell the server even if the connection stays open
    setTimeout(() => me.refresh().catch(() => undefined), 1500); // the design is given back a moment later
  };

  // "Use my own picture": a PNG or JPG from the phone becomes a design to place and order.
  const fileRef = useRef<HTMLInputElement>(null);
  const upload = (file: File, aiId: number) => {
    api.uploadDesign(file, lastDesign?.product ?? product, prefs.color)
      .then((design) => (haptic("success"), update(aiId, { status: "done", design, step: CHAT_STEPS.length }), persist([{ role: "ai", designId: design.id }])))
      .catch((e) => (haptic("error"), update(aiId, { status: "error", error: e.message })));
  };
  const pickFile = (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return toast(t("Use a PNG or JPG picture."));
    if (file.size > 15 * 1024 * 1024) return toast(t("This picture is too big. Use one under 15 MB."));
    if (busy) return toast(t("Still drawing the last one"));
    haptic();
    const ai: Msg = { id: msgId++, role: "ai", status: "working", step: 0, upload: file, request: { prompt: "", product: lastDesign?.product ?? product, prefs } };
    setMsgs((all) => [...all, ai]);
    upload(file, ai.id);
  };

  // "Improve my prompt": Claude rewrites the idea; Undo puts the original back.
  const [improving, setImproving] = useState(false);
  const before = useRef<string | null>(null);
  const improve = async () => {
    const text = prompt.trim();
    if (text.length < 3) return toast(t("Write your idea first"));
    haptic();
    setImproving(true);
    try {
      const r = await api.improvePrompt(text, lastDesign?.product ?? product, prefs.style);
      before.current = text;
      setPrompt(r.prompt);
      haptic("success");
    } catch (e) {
      toast((e as Error).message);
      void me.refresh().catch(() => undefined); // if Claude just went down, the button hides
    } finally {
      setImproving(false);
    }
  };

  const send = () => {
    const text = prompt.trim();
    if (text.length < 3) return toast(t("Write your idea first"));
    if (busy) return toast(t("Still drawing the last one"));
    if (left === 0) return nav.present({ name: "plan" });
    haptic();
    if (waiting) return answer(waiting, text, text); // typed their own answer to the question
    // a follow-up refines the last design; the first message starts a new one
    const req = refine
      ? { prompt: `${refine.prompt}. Change: ${text}`, product: refine.product, prefs }
      : { prompt: text, product, prefs };
    const user: Msg = { id: msgId++, role: "user", text };
    // A new idea: the designer may first ask one question about what they really want.
    const ai: Msg = { id: msgId++, role: "ai", status: refine ? "working" : "asking", step: 0, request: req };
    setMsgs((all) => [...all, user, ai]);
    persist([{ role: "user", text }]);
    before.current = null;
    setPrompt("");
    if (refine) return run(req, ai.id);
    askNext(req, [], ai.id);
  };
  // The designer's interview: the next question, or, once it understands (or after
  // five questions), the painting, with every answer passed along.
  const askNext = (req: { prompt: string; product: Product; prefs: Prefs }, qa: { q: string; a: string }[], aiId: number) => {
    api.askQuestion(req.prompt, req.product, req.prefs.color, qa)
      .catch(() => ({ ask: false, question: "", options: [] }))
      .then((q) => {
        if (q.ask) return (haptic(), update(aiId, { status: "question", question: q, qa }));
        const paint = qa.length ? { ...req, prefs: { ...req.prefs, direction: qa.map((x) => `${x.q} → ${x.a}`).join("; ") } } : req;
        update(aiId, { status: "working", request: paint });
        run(paint, aiId);
      });
  };
  // An answer: a tapped option or their own words asks the next question;
  // "Just paint it" paints now with the answers so far.
  const answer = (q: Extract<Msg, { role: "ai" }>, label: string | null, direction?: string) => {
    if (left === 0) return nav.present({ name: "plan" });
    haptic();
    update(q.id, { status: "done", answered: label ?? t("Just paint it") });
    const qa = [...(q.qa ?? []), ...(label && q.question ? [{ q: q.question.question, a: (direction ?? label).slice(0, 300) }] : [])];
    const user: Msg[] = label ? [{ id: msgId++, role: "user", text: label }] : [];
    if (label) persist([{ role: "user", text: label }]);
    setPrompt("");
    if (!label) {
      const paint = qa.length ? { ...q.request, prefs: { ...q.request.prefs, direction: qa.map((x) => `${x.q} → ${x.a}`).join("; ") } } : q.request;
      const ai: Msg = { id: msgId++, role: "ai", status: "working", step: 0, request: paint };
      setMsgs((all) => [...all, ...user, ai]);
      return run(paint, ai.id);
    }
    const ai: Msg = { id: msgId++, role: "ai", status: "asking", step: 0, request: q.request, qa };
    setMsgs((all) => [...all, ...user, ai]);
    askNext(q.request, qa, ai.id);
  };
  const retry = (m: Extract<Msg, { role: "ai" }>) => {
    update(m.id, { status: "working", step: 0, error: undefined });
    if (m.upload) return upload(m.upload, m.id);
    run(m.request, m.id);
  };

  const colourName = ((n) => n && t(n))(BLANK_COLOURS.find((c) => c.hex === prefs.color)?.name);
  return (
    <div className="screen" style={{ minHeight: "100%", display: "flex", flexDirection: "column", paddingBottom: "calc(var(--bottom) + 214px)" }}>
      <div className="row chat-head" style={{ justifyContent: "center" }}>
        <button className="search" style={{ flex: "none", fontWeight: 600, padding: "0 14px 0 8px", cursor: "pointer" }} aria-expanded={open} onClick={() => !chatting && setOpen(!open)}>
          <Badge kind={lastDesign?.product ?? product} />{chatting ? t("Studio") : t(product === "hoodie" ? "Design a hoodie" : "Design a T-shirt")}{!chatting && <Icon name="down" size={16} stroke={2} />}
        </button>
        <button className="circle" style={{ position: "absolute", left: 12 }} aria-label={t("Earlier chats")} aria-expanded={history} onClick={() => (haptic(), setHistory(true))}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5M12 7v5l3 2" /></svg>
        </button>
        <button className="circle" style={{ position: "absolute", right: 12 }} aria-label={t("Close")} onClick={nav.back}><Icon name="close" size={20} /></button>
        {open && (
          <div className="card drop" style={{ position: "absolute", top: "calc(var(--top) + 64px)", zIndex: 5, width: 280, padding: 8, boxShadow: "0 20px 50px rgba(0,0,0,.16)" }}>
            {(["tee", "hoodie"] as Product[]).map((p) => (
              <button key={p} className="row" style={{ width: "100%", minHeight: 48, padding: "0 12px", border: "none", background: "none", cursor: "pointer", fontSize: 16, color: "var(--ink)" }} onClick={() => (setProduct(p), setOpen(false))}>
                <span style={{ width: 18 }}>{product === p && <Icon name="check" size={18} stroke={2.2} />}</span>
                <Badge kind={p} />{t(p === "hoodie" ? "Design a hoodie" : "Design a T-shirt")}
              </button>
            ))}
          </div>
        )}
      </div>

      {!chatting && (
        <>
          <div className="col create-hero" style={{ alignItems: "center", textAlign: "center", gap: 10, marginTop: 56 }}>
            <span aria-hidden="true" className="logo" style={{ width: 112, height: 112, borderRadius: 32, background: "var(--soft)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 72, color: "color-mix(in srgb, var(--ink) 18%, transparent)" }}><span className="f-glyph">f</span></span>
            <h1 style={{ margin: "12px 0 0", fontSize: 24, fontWeight: 600, letterSpacing: -0.4, color: "var(--text2)" }}>{t("Turn your ideas into clothes")}</h1>
            <p className="muted" style={{ margin: 0, fontSize: 15 }}>{t("Printed in Tashkent, at your door tomorrow")}</p>
          </div>
          <div className="col hide-with-kb" style={{ gap: 8, alignItems: "flex-start", marginTop: "auto", paddingTop: 24 }}>
            <span className="small muted" style={{ paddingLeft: 4 }}>{t("Try")}</span>
            {IDEAS.map((x) => (
              <button key={x} className="pill" style={{ height: 40, fontSize: 14, maxWidth: "100%" }} onClick={() => (setPrompt(t(x)), ref.current?.focus())}>{t(x)}</button>
            ))}
          </div>
        </>
      )}

      {chatting && (
        <div className="col" style={{ gap: 18, marginTop: 20 }} role="log" aria-live="polite">
          {msgs.map((m) => (m.role === "user" ? <UserMsg key={m.id} text={m.text} /> : <AiReply key={m.id} m={m} nav={nav} onAnswer={(label, direction) => answer(m, label, direction)} onRetry={() => (left === 0 && !m.upload ? nav.present({ name: "plan" }) : retry(m))} />))}
          <div ref={end} />
        </div>
      )}

      <div className="card composer" style={{ borderRadius: 28, padding: "16px 12px 12px 18px", boxShadow: "0 10px 30px rgba(0,0,0,.12)" }}>
        <EngineChip />
        {/* the free-designs counter sits on the top line, so the buttons below have room */}
        <span className="small muted" style={{ position: "absolute", top: 16, right: 18, height: 34, display: "flex", alignItems: "center", whiteSpace: "nowrap" }}>{busy ? t("Drawing…") : me.data ? leftLabel(me.data.allowance) : ""}</span>
        <label htmlFor="prompt" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>{chatting ? t("Ask for a change") : t("Describe your design")}</label>
        <textarea id="prompt" ref={ref} rows={chatting ? 1 : 2} value={prompt} maxLength={400} enterKeyHint="send"
          onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && (e.preventDefault(), send())}
          onChange={(e) => setPrompt(e.target.value)} placeholder={waiting ? t("Or type your own answer") : refine ? t("Ask for a change, e.g. smaller tiles") : t("Describe your design")} style={{ width: "100%", border: "none", resize: "none", lineHeight: 1.35, background: "transparent", padding: 0, outline: "none", color: "var(--ink)" }} />
        <div className="row" style={{ marginTop: 10, gap: 6 }}>
          <button className="pill" style={{ height: 36 }} aria-label={t("Design options")} onClick={() => (ref.current?.blur(), setOptions(true))}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg>
            {colourName || prefs.placement ? [colourName, prefs.placement && ((l) => l && t(l))(PLACEMENTS.find((p) => p.key === prefs.placement)?.label)].filter(Boolean).join(" · ") : t("Options")}
          </button>
          <button className="circle" style={{ width: 36, height: 36, boxShadow: "none", flex: "none" }} aria-label={t("Use my own picture")} title={t("Use my own picture")} disabled={busy} onClick={() => (ref.current?.blur(), fileRef.current?.click())}>
            <Icon name="upload" size={17} stroke={2} />
          </button>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => (pickFile(e.target.files?.[0]), (e.target.value = ""))} />
          {/* Improve needs Claude: hidden while the server says Claude is unavailable */}
          {!me.data?.improve && before.current === null ? null : before.current !== null && !improving ? (
            <button className="pill" style={{ height: 36 }} onClick={() => (haptic(), setPrompt(before.current ?? ""), (before.current = null))}>{t("Undo")}</button>
          ) : (
            <button className="pill" style={{ height: 36, gap: 6 }} disabled={improving || busy || prompt.trim().length < 3} aria-label={t("Improve my prompt")} onClick={improve}>
              {improving ? <span className="spin-ring" style={{ width: 14, height: 14 }} /> : <Icon name="spark" size={15} stroke={2} />}
              {improving ? t("Improving…") : t("Improve")}
            </button>
          )}
          <span className="grow" />
          {busy ? (
            <button className="circle" style={{ background: "var(--ink)", color: "var(--on-ink)", border: "none", boxShadow: "none", width: 44, height: 44 }} aria-label={t("Stop")} onClick={stopDrawing}>
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24"><rect x="5" y="5" width="14" height="14" rx="3" fill="currentColor" /></svg>
            </button>
          ) : (
            <button className="circle" style={{ background: "var(--ink)", color: "var(--on-ink)", border: "none", boxShadow: "none", width: 44, height: 44 }} aria-label={t("Send")} onClick={send}>
              <Icon name="up" size={20} stroke={2.2} />
            </button>
          )}
        </div>
      </div>
      <Sheet open={history} onClose={() => setHistory(false)} title={t("Earlier chats")}>
        <button className="btn" onClick={newChat} disabled={busy}><Icon name="plus" size={18} stroke={2.2} />{t("New chat")}</button>
        <div className="col" style={{ gap: 2, maxHeight: "50vh", overflowY: "auto" }}>
          {(chats.data ?? []).length === 0 && <p className="small muted" style={{ margin: "8px 4px" }}>{t("No earlier chats yet.")}</p>}
          {(chats.data ?? []).map((c) => (
            <div key={c.id} className="row" style={{ gap: 8, minHeight: 56, borderBottom: "1px solid var(--line)" }}>
              <button className="col grow" disabled={busy} onClick={() => (haptic(), openChat(c), setHistory(false))} style={{ border: "none", background: "none", textAlign: "left", padding: "8px 4px", cursor: "pointer", color: "var(--ink)", gap: 2, minWidth: 0 }}>
                <span style={{ fontWeight: c.id === chatId.current ? 700 : 500, fontSize: 15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.title}</span>
                <span className="small muted">{new Date(c.updatedAt).toLocaleDateString(lang === "en" ? "en-GB" : lang === "ru" ? "ru-RU" : "uz-Latn-UZ", { day: "numeric", month: "short" })} · {c.items.filter((i) => i.role === "ai").length} ✦</span>
              </button>
              <button className="circle" style={{ width: 40, height: 40, boxShadow: "none" }} aria-label={t("Delete chat")}
                onClick={() => api.deleteChat(c.id).then(() => (c.id === chatId.current && newChat(), chats.refresh()))}><Icon name="close" size={16} /></button>
            </div>
          ))}
        </div>
      </Sheet>
      <Sheet open={options} onClose={() => setOptions(false)} title={t("Options")}>
        <div className="col" style={{ gap: 10 }}>
          <span className="label">{t("Blank colour")}</span>
          <div className="row" style={{ flexWrap: "wrap", gap: 10 }}>
            <button aria-pressed={!prefs.color} onClick={() => setPrefs({ ...prefs, color: undefined })} className="pill" style={{ height: 40, ...(prefs.color ? {} : { background: "var(--ink)", color: "var(--on-ink)", borderColor: "var(--ink)" }) }}>{t("Any")}</button>
            {BLANK_COLOURS.map((c) => (
              <button key={c.hex} aria-label={t(c.name)} aria-pressed={prefs.color === c.hex} onClick={() => (haptic(), setPrefs({ ...prefs, color: c.hex }))}
                style={{ width: 40, height: 40, borderRadius: 999, background: c.hex, border: "1px solid rgba(128,128,128,.45)", boxShadow: prefs.color === c.hex ? "0 0 0 3px var(--surface), 0 0 0 5px var(--ink)" : "none", cursor: "pointer" }} />
            ))}
          </div>
        </div>
        <div className="col" style={{ gap: 6 }}>
          <span className="label">{t("Print placement")}</span>
          {PLACEMENTS.map((p) => (
            <button key={p.label} onClick={() => (haptic(), setPrefs({ ...prefs, placement: p.key }))} className="row" style={{ minHeight: 52, padding: "0 4px", border: "none", background: "none", cursor: "pointer", textAlign: "left", color: "var(--ink)" }}>
              <span className="col grow"><span style={{ fontSize: 15, fontWeight: 500 }}>{t(p.label)}</span><span className="small muted">{t(p.hint)}</span></span>
              {prefs.placement === p.key && <Icon name="check" size={18} stroke={2.4} />}
            </button>
          ))}
        </div>
        <button className="btn" onClick={() => setOptions(false)}>{t("Done")}</button>
      </Sheet>
    </div>
  );
}

// Who designs: Higgsfield AI, shown as a small chip in the chat box.
function EngineChip() {
  const [broken, setBroken] = useState(false);
  return (
    <div className="row" aria-label={`${t("Designer")}: Higgsfield AI`} style={{ gap: 8, marginBottom: 10, fontSize: 14, fontWeight: 600, height: 34 }}>
      {broken ? null : <img src="/brand/higgsfield.svg" alt="" width={20} height={20} onError={() => setBroken(true)} style={{ width: 20, height: 20, borderRadius: 6, objectFit: "contain", flex: "none", display: "block" }} />}
      Higgsfield AI
    </div>
  );
}

// Playful status words while Forma works// Playful status words while Forma works, the way Claude shows "Thinking…".
const pickWord = (not?: string) => {
  const words = WHIMSY[lang];
  let w = not;
  while (w === not) w = words[Math.floor(Math.random() * words.length)];
  return w!;
};

function Whimsy({ step }: { step: string }) {
  const [word, setWord] = useState(() => pickWord());
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    const t0 = Date.now();
    const tick = setInterval(() => setSecs(Math.floor((Date.now() - t0) / 1000)), 1000);
    const swap = setInterval(() => setWord((w) => pickWord(w)), 2600);
    return () => (clearInterval(tick), clearInterval(swap));
  }, []);
  return (
    <div className="col" style={{ gap: 4 }} role="status" aria-live="off">
      <div className="row" style={{ gap: 8, fontSize: 15 }}>
        <svg className="whimsy-mark" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--blue)" strokeWidth="2.6" strokeLinecap="round">
          <path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4" />
        </svg>
        <span key={word} className="whimsy-word" style={{ fontWeight: 600 }}>{word}…</span>
        <span className="muted small" style={{ fontVariantNumeric: "tabular-nums" }}>{secs}s</span>
      </div>
      <span className="small muted" style={{ paddingLeft: 24 }}>{t(step)}</span>
    </div>
  );
}

// One reply from Forma: steps while drawing, then the three designs.
function AiReply({ m, nav, onRetry, onAnswer }: { m: Extract<Msg, { role: "ai" }>; nav: Nav; onRetry: () => void; onAnswer: (label: string | null, direction?: string) => void }) {
  const [sel, setSel] = useState<Variant["key"]>("A");
  const head = (
    <div className="row" style={{ gap: 8 }}>
      <span aria-hidden="true" className="logo" style={{ width: 28, height: 28, borderRadius: 9, background: "var(--ink)", color: "var(--on-ink)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20 }}><span className="f-glyph">f</span></span>
      <span style={{ fontWeight: 600, fontSize: 14 }}>Forma Studio AI</span>
    </div>
  );
  if (m.status === "working" && m.upload) {
    return (
      <div className="col msg-in" style={{ gap: 10 }}>
        {head}
        <Whimsy step={t("Uploading your picture")} />
        <div className="shimmer" style={{ height: 120, borderRadius: 18 }} />
      </div>
    );
  }
  if (m.status === "asking") {
    return (
      <div className="col msg-in" style={{ gap: 10 }}>
        {head}
        <Whimsy step={t("Thinking about your idea")} />
      </div>
    );
  }
  // The designer's question, with three answers to tap (or type your own, or skip).
  if (m.question && (m.status === "question" || m.answered)) {
    const q = m.question;
    const live = m.status === "question";
    return (
      <div className="col msg-in" style={{ gap: 10 }}>
        {head}
        {(m.qa?.length ?? 0) > 0 && <span className="small muted">{t("Question {n}", { n: (m.qa?.length ?? 0) + 1 })}</span>}
        <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5, fontWeight: 500 }}>{q.question}</p>
        <div className="col" style={{ gap: 8 }}>
          {q.options.map((o) => {
            const picked = m.answered === o.label;
            return (
              <button key={o.label} className="choice" disabled={!live} aria-pressed={picked} onClick={() => onAnswer(o.label, `${o.label}: ${o.detail}`)}
                style={{ opacity: live || picked ? 1 : 0.45 }}>
                <span style={{ fontWeight: 600, fontSize: 15 }}>{o.label}</span>
                {o.detail && <span className="small muted" style={{ lineHeight: 1.35 }}>{o.detail}</span>}
              </button>
            );
          })}
        </div>
        {live
          ? <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              <button className="pill" style={{ height: 38 }} onClick={() => onAnswer(null)}><Icon name="ai" size={15} stroke={2} />{t("Just paint it")}</button>
              <span className="small muted">{t("or type your own answer")}</span>
            </div>
          : m.answered === t("Just paint it") && <span className="small muted">{t("Just paint it")}</span>}
      </div>
    );
  }
  if (m.status === "working") {
    const painted = m.request.prefs.style === "painted";
    const PAINT_STEPS = ["Reading your idea", "Writing the brief", "Painting your picture", "Checking it on the garment", "Polishing it for print"];
    return (
      <div className="col msg-in" style={{ gap: 10 }}>
        {head}
        <Whimsy step={painted ? t(PAINT_STEPS[Math.min(m.step, PAINT_STEPS.length - 1)]) : CHAT_STEPS[Math.min(m.step, CHAT_STEPS.length - 1)]} />
        <div className="row" style={{ gap: 8 }}>{(m.request.prefs.style === "painted" ? [0] : [0, 1, 2]).map((i) => <div key={i} className="shimmer grow" style={{ height: 120, borderRadius: 18, animationDelay: `${i * 150}ms` }} />)}</div>
      </div>
    );
  }
  if (m.status === "error" || !m.design) {
    return (
      <div className="col msg-in" style={{ gap: 10 }}>
        {head}
        <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5 }}>{m.error ?? t("Something went wrong.")}{m.code === "limit" && ` ${t("Forma Plus gives you 50 more for 30 days.")}`}</p>
        {m.code === "limit"
          ? <button className="pill" style={{ alignSelf: "flex-start", height: 40, fontWeight: 600 }} onClick={() => nav.present({ name: "plan" })}><Icon name="spark" size={15} stroke={2} />{t("Get Forma Plus")}</button>
          : <button className="pill" style={{ alignSelf: "flex-start", height: 40, fontWeight: 600 }} onClick={onRetry}>{t("Try again")}</button>}
      </div>
    );
  }
  const d = m.design;
  const v = d.variants.find((x) => x.key === sel) ?? d.variants[0];
  return (
    <div className="col msg-in" style={{ gap: 10 }}>
      {head}
      <p style={{ margin: 0, fontSize: 15, lineHeight: 1.5 }}>{v.own ? t("Here's your picture on the garment.") : d.variants.length > 1 ? t("Here are three takes.") : t("Here's your design.")} {t(v.description)}</p>
      <div className="chips">
        <span className="pill" style={{ cursor: "default" }}>{t(d.brief.palette)}</span>
        <span className="pill" style={{ cursor: "default" }}><Icon name="spark" size={15} stroke={2} />{t(d.brief.motif)}</span>
        <span className="pill" style={{ cursor: "default" }}>{t(d.brief.print)}</span>
      </div>
      <div className="swap" key={v.key} style={{ position: "relative", height: 260, borderRadius: 24, background: bgFor(v.garmentColor), display: "flex", alignItems: "center", justifyContent: "center" }}>
        <div style={{ width: 210 }}><Mockup product={d.product} variant={v} /></div>
        <span className="glasschip" style={{ position: "absolute", left: 12, bottom: 12 }}>{v.key} · {t(v.name)}</span>
        <button aria-label={t("View in 3D")} onClick={() => nav.go({ name: "view3d", design: d, variant: v.key })} className="circle" style={{ position: "absolute", right: 10, bottom: 10, width: 40, height: 40, fontWeight: 700, fontSize: 12 }}>3D</button>
        <SaveButton design={d} size={40} style={{ position: "absolute", right: 10, top: 10 }} />
      </div>
      {d.variants.length > 1 && <div className="row" style={{ gap: 8 }}>
        {d.variants.map((x) => (
          <button key={x.key} onClick={() => (haptic(), setSel(x.key))} aria-pressed={x.key === sel} aria-label={t("Version {k}, {name}", { k: x.key, name: t(x.name) })} className="grow col thumb" style={{ height: 96, borderRadius: 16, border: x.key === sel ? "3px solid var(--ink)" : "3px solid transparent", background: bgFor(x.garmentColor), alignItems: "center", justifyContent: "center", padding: "4px 12px", cursor: "pointer" }}>
            <div style={{ width: 56 }}><Mockup product={d.product} variant={x} /></div>
            <span style={{ fontSize: 11, fontWeight: 600, color: "var(--ink)" }}>{x.key}</span>
          </button>
        ))}
      </div>}
      <button className="btn" style={{ alignSelf: "stretch" }} onClick={() => nav.go({ name: "make", design: d, variant: v.key })}>{d.variants.length > 1 ? t("Use {k} · order it", { k: v.key }) : t("Order it")}<Icon name="chev" size={16} stroke={2.2} /></button>
      <PublishButton design={d} />
    </div>
  );
}

/* ---------- 4. Designing… ---------- */
const STEPS = ["Read your idea", "Wrote the brief", "Drawing 3 versions", "Checking print size and colours"];
export function Generating({ nav, prompt, product, prefs }: { nav: Nav; prompt: string; product: Product; prefs?: Prefs }) {
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [limit, setLimit] = useState(false);
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    setError(null);
    setLimit(false);
    setStep(0);
    const timers = [1500, 6000, 30000].map((t, i) => setTimeout(() => alive && setStep(i + 1), t));
    api.createDesign(prompt, product, prefs)
      .then((d) => alive && (haptic("success"), nav.replace({ name: "takes", design: d })))
      .catch((e) => alive && (haptic("error"), setError(e.message), setLimit((e as ApiError).code === "limit")));
    return () => {
      alive = false;
      timers.forEach(clearTimeout);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n]);
  return (
    <div className="screen col" style={{ gap: 12 }}>
      <div className="row" style={{ justifyContent: "center", position: "relative" }}>
        <span className="search" style={{ flex: "none", fontWeight: 600, cursor: "default" }}><span className="pulse" style={{ width: 10, height: 10, borderRadius: 999, background: "var(--blue)" }} />{t(product === "hoodie" ? "Designing your hoodie" : "Designing your T-shirt")}</span>
        <button className="circle" style={{ position: "absolute", right: 0 }} aria-label={t("Cancel")} onClick={nav.back}><Icon name="close" size={20} /></button>
      </div>
      <p className="bubble">{prompt}</p>
      {error ? (
        <div className="col" style={{ gap: 12 }}>
          <div className="error">{error}{limit && ` ${t("Forma Plus gives you 50 more for 30 days.")}`}</div>
          <div className="row">{limit
            ? <button className="btn" style={{ height: 48 }} onClick={() => nav.present({ name: "plan" })}>{t("Get Forma Plus")}</button>
            : <button className="btn" style={{ height: 48 }} onClick={() => setN(n + 1)}>{t("Try again")}</button>}<button className="btn light" style={{ height: 48 }} onClick={nav.back}>{t("Edit idea")}</button></div>
        </div>
      ) : (
        <>
          <ol className="card col stagger" style={{ listStyle: "none", margin: 0, gap: 12 }}>
            {STEPS.map((s, i) => (
              <li key={s} className="row" style={{ gap: 12, fontSize: 14, fontWeight: i === step ? 600 : 500, color: i > step ? "var(--muted)" : "var(--ink)" }}>
                {i < step ? <span style={{ width: 22, height: 22, borderRadius: 999, background: "var(--ink)", color: "var(--on-ink)", display: "flex", alignItems: "center", justifyContent: "center" }}><Icon name="check" size={12} stroke={2.8} /></span>
                  : i === step ? <span className="pulse" style={{ width: 22, height: 22, borderRadius: 999, background: "var(--blue)" }} />
                  : <span style={{ width: 22, height: 22, borderRadius: 999, border: "2px solid #d5d5d0" }} />}
                {t(s)}
              </li>
            ))}
          </ol>
          <div className="shimmer" style={{ height: 250, borderRadius: 26 }} />
          <div className="row">{[0, 1, 2].map((i) => <div key={i} className="shimmer grow" style={{ height: 92, borderRadius: 18, animationDelay: `${i * 150}ms` }} />)}</div>
          <p className="small muted" style={{ textAlign: "center" }}>{t("Usually ready in under a minute")}</p>
        </>
      )}
    </div>
  );
}

/* ---------- 5. Three takes ---------- */
export function Takes({ nav, design }: { nav: Nav; design: Design }) {
  const [sel, setSel] = useState(design.variants[0].key);
  const [change, setChange] = useState("");
  const v = design.variants.find((x) => x.key === sel)!;
  const refine = (extra: string) => nav.go({ name: "generating", prompt: `${design.prompt}. Change: ${extra}`, product: design.product });
  return (
    <div className="screen col" style={{ gap: 10 }}>
      <div className="row between">
        <button className="circle" aria-label={t("Back")} onClick={nav.back}><Icon name="back" size={20} stroke={2} /></button>
        <span className="title">{t("Three takes")}</span>
        <button className="circle" aria-label={t("Generate 3 more")} onClick={() => nav.go({ name: "generating", prompt: design.prompt, product: design.product })}><Icon name="remix" size={20} /></button>
      </div>
      <UserMsg text={design.prompt} still />
      <div className="chips">
        <span className="pill" style={{ cursor: "default" }}><span style={{ display: "flex", gap: 3 }}>{v.inkColors.concat(v.garmentColor).slice(0, 3).map((c) => <span key={c} style={{ width: 14, height: 14, borderRadius: 999, background: c, border: "1px solid rgba(0,0,0,.08)" }} />)}</span>{t(design.brief.palette)}</span>
        <span className="pill" style={{ cursor: "default" }}><Icon name="spark" size={15} stroke={2} />{t(design.brief.motif)}</span>
        <span className="pill" style={{ cursor: "default" }}><Icon name="brush" size={15} stroke={2} />{t(design.brief.print)}</span>
      </div>
      <div className="swap" key={v.key} style={{ position: "relative", height: 280, borderRadius: 26, background: bgFor(v.garmentColor), display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
        <div className="float" style={{ width: 230 }}><Mockup product={design.product} variant={v} /></div>
        <span className="glasschip" style={{ position: "absolute", left: 14, bottom: 14 }}>{v.key} · {t(v.name)}</span>
        <span className="glasschip row" style={{ position: "absolute", top: 14, right: 14, gap: 6, fontSize: 12 }}><Icon name="check" size={14} stroke={2.4} />{t("Print-ready")}</span>
      </div>
      <p key={v.key + "d"} className="page-fade" style={{ margin: "0 4px", fontSize: 14, lineHeight: 1.45, color: "var(--text2)", minHeight: 40 }}>{t(v.description)}</p>
      <div className="row">
        {design.variants.map((x) => (
          <button key={x.key} onClick={() => (haptic(), setSel(x.key))} aria-pressed={x.key === sel} aria-label={t("Version {k}, {name}", { k: x.key, name: t(x.name) })} className="grow col thumb" style={{ position: "relative", height: 112, borderRadius: 18, border: x.key === sel ? "3px solid var(--ink)" : "3px solid transparent", background: bgFor(x.garmentColor), alignItems: "center", padding: "6px 14px", gap: 2, cursor: "pointer" }}>
            <div style={{ width: 62 }}><Mockup product={design.product} variant={x} /></div>
            <span style={{ fontSize: 12, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "100%" }}>{x.key} · {t(x.name)}</span>
          </button>
        ))}
      </div>
      {design.userId > 0 && <div style={{ marginTop: 14 }}><PublishButton design={design} /></div>}
      <div className="bottom">
        <div className="row">
          <form className="search" style={{ cursor: "text" }} onSubmit={(e) => (e.preventDefault(), change.trim() && refine(change.trim()))}>
            <label htmlFor="change" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>{t("Ask for a change")}</label>
            <input id="change" value={change} onChange={(e) => setChange(e.target.value)} placeholder={t("Ask for a change")} style={{ border: "none", background: "transparent", outline: "none", width: "100%", fontSize: 15 }} />
          </form>
          <button className="btn" onClick={() => nav.go({ name: "make", design, variant: sel })}>{t("Use {k}", { k: sel })}<Icon name="chev" size={16} stroke={2.2} /></button>
        </div>
      </div>
    </div>
  );
}

/* ---------- 6. Make it real ---------- */
export function Make({ nav, design, variant }: { nav: Nav; design: Design; variant: Variant["key"] }) {
  const [vk, setVk] = useState(variant);
  const v = design.variants.find((x) => x.key === vk) ?? design.variants[0];
  const plain = design.brief.print === "No print";
  const [side, setSide] = useState<"front" | "back">("front");
  const prints = usePrints(design, v);
  const me = useLoad("me", api.me);
  const price = me.data?.prices[design.product];
  const [size, setSize] = useState<Size>("M");
  const [qty, setQty] = useState(1);
  const error = null as string | null;

  return (
    <div className="screen" style={{ paddingBottom: 200 }}>
      <div className="row between">
        <button className="circle" aria-label={t("Back")} onClick={nav.back}><Icon name="back" size={20} stroke={2} /></button>
        <span className="title">{t("Make it real")}</span>
        <SaveButton design={design} />
      </div>
      <div className="swap" key={v.key} style={{ position: "relative", marginTop: 12, height: 320, borderRadius: 28, background: bgFor(v.garmentColor), display: "flex", alignItems: "center", justifyContent: "center" }}>
        <button aria-label={t("Zoom in")} onClick={() => openZoom({ product: design.product, variant: v, side, prints: plain ? undefined : prints })} style={{ width: 240, marginTop: -24, padding: 0, border: "none", background: "none", cursor: "zoom-in" }}><div className="float"><Mockup product={design.product} variant={v} side={side} prints={plain ? undefined : prints} /></div></button>
        <button className="circle" aria-label={t("Zoom in")} onClick={() => openZoom({ product: design.product, variant: v, side, prints: plain ? undefined : prints })} style={{ position: "absolute", top: 10, right: 10, width: 40, height: 40 }}><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4M8 11h6M11 8v6" /></svg></button>
        <span className="glasschip" style={{ position: "absolute", top: 14, left: 14 }}>{plain ? t(v.name) : t("Version {k} · {name}", { k: v.key, name: t(v.name) })}</span>
        <div className="glasschip row" style={{ position: "absolute", bottom: 14, left: "50%", transform: "translateX(-50%)", padding: 4, gap: 0 }}>
          {(["front", "back"] as const).map((x) => (
            <button key={x} aria-pressed={side === x} onClick={() => (haptic(), setSide(x))} style={{ height: 36, padding: "0 16px", borderRadius: 999, border: "none", background: side === x ? "var(--ink)" : "transparent", color: side === x ? "var(--bg)" : "var(--ink)", fontWeight: 600, fontSize: 13, cursor: "pointer" }}>{x === "front" ? t("Front") : t("Back side")}</button>
          ))}
        </div>
        {!plain && side === "back" && !prints.some((p) => p.spot === "back" || p.spot === "neck") && (
          <button className="pill" onClick={() => (haptic(), addSpot(design, v, prints, "back"), toast(t("Added to the back."), "ok"))} style={{ position: "absolute", top: "42%", left: "50%", transform: "translate(-50%, -50%)", height: 44, gap: 8, fontWeight: 600, background: "var(--ink)", color: "var(--bg)", border: "none", boxShadow: "0 10px 24px rgba(0,0,0,.3)" }}>
            <Icon name="plus" size={16} stroke={2.4} />{t("Add to the back")}
          </button>
        )}
        <button aria-label={t("View in 3D")} onClick={() => nav.go({ name: "view3d", design, variant: v.key })} style={{ position: "absolute", bottom: 14, right: 14, width: 48, height: 48, borderRadius: 999, border: "none", background: "var(--ink)", color: "var(--bg)", fontWeight: 700, fontSize: 14, cursor: "pointer", boxShadow: "0 8px 20px rgba(0,0,0,.25)" }}>3D</button>
      </div>
      <div className="col" style={{ padding: "18px 6px 0", gap: 20 }}>
        <div className="row between" style={{ alignItems: "flex-start" }}>
          <div className="col grow" style={{ gap: 4 }}>
            <h1 className="h1">{plain ? (design.product === "hoodie" ? t("Classic hoodie") : t("Classic T-shirt")) : `${t(v.name)} ${productWord(design.product)}`}</h1>
            <p className="small muted" style={{ margin: 0 }}>{t(plain ? "Plain blank, no print" : design.author === "Forma" ? "Forma design · printed in Tashkent" : "One of one · printed in Tashkent")}</p>
          </div>
          <div className="col" style={{ alignItems: "flex-end" }}>
            <span style={{ fontSize: 20, fontWeight: 700 }}>{price ? fmt(price) : "…"}</span>
            <span className="small muted">{t("so'm")}</span>
          </div>
        </div>
        {design.variants.length > 1 && (
          <div className="col" style={{ gap: 8 }}>
            <span className="label">{plain ? t("Colour") : t("Version")} · {t(v.name)}</span>
            <div className="row" style={{ gap: 10 }}>
              {design.variants.map((x) => (
                <button key={x.key} aria-label={t(x.name)} aria-pressed={x.key === v.key} onClick={() => (haptic(), setVk(x.key))} style={{ width: 40, height: 40, borderRadius: 999, background: x.garmentColor, border: "1px solid rgba(128,128,128,.45)", boxShadow: x.key === v.key ? "0 0 0 3px var(--bg), 0 0 0 5px var(--ink)" : "none", cursor: "pointer" }} />
              ))}
            </div>
          </div>
        )}
        {!plain && (
          <button className="card row between" onClick={() => (haptic(), nav.go({ name: "place", design, variant: v.key }))} style={{ textAlign: "left", cursor: "pointer", border: "1px solid var(--line)", gap: 12 }}>
            <div className="col" style={{ gap: 4, minWidth: 0 }}>
              <span style={{ fontSize: 15, fontWeight: 600 }}>{tp("Where it's printed")}</span>
              <span className="small muted">{printsSummary(design, v, prints) || tp("Add at least one spot")}</span>
            </div>
            <span className="row" style={{ gap: 4, flex: "none", fontWeight: 600, fontSize: 14 }}>{tp("Edit placement")}<Icon name="chev" size={16} stroke={2} /></span>
          </button>
        )}
        <div className="col" style={{ gap: 8 }}>
          <span className="label">{t("Size")}</span>
          <div className="row" style={{ gap: 6 }}>
            {SIZES.map((s) => (
              <button key={s} aria-pressed={s === size} onClick={() => setSize(s)} style={{ width: 56, height: 44, borderRadius: 14, border: s === size ? "none" : "1px solid var(--line)", background: s === size ? "var(--ink)" : "var(--surface)", color: s === size ? "var(--on-ink)" : "var(--ink)", fontWeight: s === size ? 600 : 400, cursor: "pointer" }}>{s}</button>
            ))}
          </div>
        </div>
        <div className="row between">
          <span style={{ fontSize: 15, fontWeight: 600 }}>{t("Quantity")}</span>
          <div className="row" style={{ gap: 0, border: "1px solid var(--line)", borderRadius: 999, background: "var(--surface)" }}>
            <button aria-label={t("Fewer")} onClick={() => setQty(Math.max(1, qty - 1))} style={{ width: 44, height: 44, border: "none", background: "none", fontSize: 20, cursor: "pointer" }}>−</button>
            <span style={{ minWidth: 24, textAlign: "center", fontWeight: 600 }}>{qty}</span>
            <button aria-label={t("More")} onClick={() => setQty(Math.min(50, qty + 1))} style={{ width: 44, height: 44, border: "none", background: "none", fontSize: 20, cursor: "pointer" }}>+</button>
          </div>
        </div>
        <div className="card col" style={{ gap: 8 }}>
          <span style={{ fontSize: 15, fontWeight: 600 }}>{t("Tech pack")}</span>
          <span className="small muted">{t("Sent to the print shop the moment you pay")}</span>
          <dl style={{ margin: "6px 0 0", display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 12px", fontSize: 13 }}>
            <dt className="muted">{t("Blank")}</dt><dd style={{ margin: 0 }}>{productLabel(design.product)}, <span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 999, background: v.garmentColor, border: "1px solid rgba(128,128,128,.45)" }} /> {t(blankName(v.garmentColor))}</dd>
            <dt className="muted">{t("Print")}</dt><dd style={{ margin: 0 }}>{plain ? t("None") : `${t(design.brief.print)}, ${printsSummary(design, v, prints)}`}</dd>
            {!plain && <><dt className="muted">{t("File")}</dt><dd style={{ margin: 0 }}>{t("Vector SVG")}</dd></>}
          </dl>
        </div>
        {error && <div className="error" role="alert">{error}</div>}
      </div>
      <div className="bottom">
        <div className="col" style={{ gap: 8 }}>
          <div className="row between small muted"><span>{tf("Step {n} of 3", { n: 1 })}</span><span>{price ? `${fmt(price * qty)} ${t("so'm")}` : ""}</span></div>
          <button className="btn" style={{ width: "100%" }} disabled={!price || (!plain && !prints.length && v.placement !== "sleeves" && v.placement !== "hem")}
            onClick={() => (haptic(), nav.go({ name: "delivery", design, variant: v.key, draft: { designId: design.id, variant: v.key, size, qty, prints: plain ? [] : prints } }))}>
            {tf("Continue")} · {tf("Delivery")}
          </button>
        </div>
      </div>
    </div>
  );
}

// "2 free designs left", "38 left on Plus", "No designs left".
function leftLabel(a: Allowance) {
  if (a.left <= 0) return t("No designs left");
  if (a.plan) return t("{n} left on Plus", { n: a.left });
  return a.left === 1 ? t("1 free design left") : t("{n} free designs left", { n: a.left });
}

const dateLabel = (ms: number) =>
  new Date(ms).toLocaleDateString(lang === "en" ? "en-GB" : lang === "ru" ? "ru-RU" : "uz-Latn-UZ", { day: "numeric", month: "long" });

/* ---------- Forma Plus ---------- */
export function Plan({ nav }: { nav: Nav }) {
  const me = useLoad("me", api.me);
  const plan = me.data?.plan;
  const a = me.data?.allowance;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [demo, setDemo] = useState<{ id: string; amount: number } | null>(null);
  const [waiting, setWaiting] = useState<{ id: string; link: string; amount: number } | null>(null);
  const [soon, setSoon] = useState(false);

  const done = async () => {
    await me.refresh().catch(() => undefined);
    toast(t("Forma Plus is on"), "ok");
    nav.back();
  };

  // While Telegram reports the payment as pending, check until it lands.
  useEffect(() => {
    if (!waiting) return;
    const tm = setInterval(async () => {
      const r = await api.planPurchase(waiting.id).catch(() => null);
      if (r?.purchase.status === "paid") (clearInterval(tm), void done());
    }, 3000);
    return () => clearInterval(tm);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting]);

  function openInvoice(link: string, id: string, amount: number) {
    tg?.openInvoice?.(link, (status) => {
      setBusy(false);
      if (status === "paid") setWaiting({ id, link, amount }); // the bot switches it on a moment later
      else if (status === "pending") setWaiting({ id, link, amount });
      else if (status === "failed") setError(t("The payment didn't go through. Please try again."));
    });
  }
  async function buy() {
    setError(null);
    // Not on sale yet: say so, nothing is switched on.
    if (plan && plan.open === false) return (haptic(), setSoon(true));
    setBusy(true);
    try {
      const { purchase, invoiceLink } = await api.buyPlan();
      if (invoiceLink && tg?.openInvoice) openInvoice(invoiceLink, purchase.id, purchase.amount);
      else (setBusy(false), setDemo({ id: purchase.id, amount: purchase.amount }));
    } catch (e) {
      setBusy(false);
      setError((e as Error).message);
    }
  }
  async function demoPay() {
    if (!demo) return;
    setBusy(true);
    await api.demoPayPlan(demo.id).catch(() => null);
    setDemo(null);
    setBusy(false);
    await done();
  }

  const perks = plan
    ? [
        t("{n} designs, three versions each", { n: plan.designs }),
        t("Change any design by chatting with Forma"),
        t("Paid once with Click or Payme. It doesn't renew by itself."),
      ]
    : [];
  return (
    <div className="screen" style={{ paddingBottom: 200 }}>
      <div className="row between">
        <span style={{ width: 44 }} />
        <span className="title">Forma Plus</span>
        <button className="circle" aria-label={t("Close")} onClick={nav.back}><Icon name="close" size={20} /></button>
      </div>
      {!plan || !a ? (
        <div className="col" style={{ gap: 12, marginTop: 20 }}><div className="shimmer" style={{ height: 220, borderRadius: 28 }} /><div className="shimmer" style={{ height: 160, borderRadius: 22 }} /></div>
      ) : (
        <div className="col stagger" style={{ gap: 14, marginTop: 16 }}>
          <div className="col" style={{ borderRadius: 28, padding: "26px 24px", background: "var(--ink)", color: "var(--on-ink)", gap: 4 }}>
            <span className="small" style={{ opacity: 0.7 }}>{t("{n} days", { n: plan.days })}</span>
            <span style={{ fontSize: 56, fontWeight: 700, letterSpacing: -2, lineHeight: 1 }}>{plan.designs}</span>
            <span style={{ fontSize: 17, fontWeight: 600 }}>{t("designs")}</span>
            <span style={{ marginTop: 18, fontSize: 22, fontWeight: 700, letterSpacing: -0.5 }}>{fmt(plan.price)} <span style={{ fontSize: 14, fontWeight: 600, opacity: 0.7 }}>{t("so'm")}</span></span>
          </div>
          <div className="card row" style={{ gap: 12 }}>
            <span style={{ width: 40, height: 40, flex: "none", borderRadius: 999, background: "var(--soft)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700 }}>{a.left}</span>
            <div className="col grow">
              <span style={{ fontWeight: 600, fontSize: 15 }}>{leftLabel(a)}</span>
              <span className="small muted">{a.plan ? t("Plus is on until {date}", { date: dateLabel(a.plan.until) }) : a.left > 0 ? t("Free to start.") : t("You've used your free designs. Forma Plus opens soon.")}</span>
            </div>
          </div>
          <ul className="card col" style={{ listStyle: "none", margin: 0, gap: 14 }}>
            {perks.map((p) => (
              <li key={p} className="row" style={{ gap: 12, alignItems: "flex-start", fontSize: 15, lineHeight: 1.4 }}>
                <span style={{ width: 22, height: 22, flex: "none", borderRadius: 999, background: "var(--ink)", color: "var(--on-ink)", display: "flex", alignItems: "center", justifyContent: "center", marginTop: 1 }}><Icon name="check" size={12} stroke={2.8} /></span>
                {p}
              </li>
            ))}
          </ul>
          {error && <div className="error" role="alert">{error}</div>}
        </div>
      )}
      <div className="bottom">
        <div className="col" style={{ gap: 8 }}>
          <div className="row between small muted"><span>{t("Click or Payme in Telegram")}</span><span>{plan ? t("{n} days", { n: plan.days }) : ""}</span></div>
          <button className="btn" style={{ width: "100%" }} disabled={busy || !plan} onClick={buy}>
            {busy ? t("Opening payment…") : a?.plan ? t("Add {n} designs · {amount} so'm", { n: plan!.designs, amount: fmt(plan!.price) }) : t("Pay {amount} so'm", { amount: plan ? fmt(plan.price) : "" })}
          </button>
        </div>
      </div>
      {waiting && (
        <PaySheet waiting label="Forma Plus · Click / Payme" title={t("Waiting for your payment")} amount={waiting.amount} text={t("Confirm it in the payment app. This page moves on by itself once the payment arrives.")} onClose={() => setWaiting(null)}>
          <button className="btn" onClick={() => openInvoice(waiting.link, waiting.id, waiting.amount)}>{t("Open payment again")}</button>
          <button className="linkbtn" onClick={() => setWaiting(null)}>{t("Cancel")}</button>
        </PaySheet>
      )}
      {soon && (
        <>
          <button className="scrim" aria-label={t("Close")} onClick={() => setSoon(false)} />
          <div className="sheet" role="dialog" aria-label={t("Forma Plus opens soon")} style={{ gap: 6 }}>
            <span aria-hidden="true" style={{ alignSelf: "center", width: 40, height: 5, borderRadius: 999, background: "#e0e0dc", marginBottom: 14 }} />
            <span className="label">Forma Plus</span>
            <h2 className="h1" style={{ fontSize: 24, letterSpacing: -0.6 }}>{t("Forma Plus opens soon")}</h2>
            <p className="muted" style={{ margin: "8px 0 16px", fontSize: 15, lineHeight: 1.45 }}>{t("We're getting payments ready. Check back very soon.")}</p>
            <button className="btn" onClick={() => setSoon(false)}>{t("Got it")}</button>
          </div>
        </>
      )}
      {demo && (
        <PaySheet label={t("Forma Plus · test")} title={t("Test payment")} amount={demo.amount} text={t("Card payments aren't switched on yet. This switches Forma Plus on without charging anything.")} onClose={() => setDemo(null)}>
          <button className="btn" disabled={busy} onClick={demoPay}>{t("Confirm test payment")}</button>
          <button className="linkbtn" onClick={() => setDemo(null)}>{t("Cancel")}</button>
        </PaySheet>
      )}
    </div>
  );
}

function PaySheet({ label, title, amount, text, onClose, children, waiting = false }: { label: string; title: string; amount: number; text: string; onClose: () => void; children: React.ReactNode; waiting?: boolean }) {
  return (
    <>
      <button className="scrim" aria-label={t("Close")} onClick={onClose} />
      <div className="sheet" role="dialog" aria-label={title} style={{ gap: 6 }}>
        <span aria-hidden="true" style={{ alignSelf: "center", width: 40, height: 5, borderRadius: 999, background: "#e0e0dc", marginBottom: 14 }} />
        <span className="label">{label}</span>
        <h2 className="h1" style={{ fontSize: 24, letterSpacing: -0.6 }}>{title}</h2>
        <span style={{ fontSize: 36, fontWeight: 700, letterSpacing: -1.2, marginTop: 10 }}>{fmt(amount)} <span style={{ fontSize: 16, fontWeight: 600, color: "var(--muted)", letterSpacing: 0 }}>{t("so'm")}</span></span>
        {waiting ? (
          <div role="progressbar" aria-label={t("Waiting for the payment")} style={{ height: 4, borderRadius: 999, overflow: "hidden", margin: "14px 0 10px" }}>
            <div className="shimmer" style={{ height: "100%", background: "linear-gradient(90deg, #e8edff 30%, #2f5bff 50%, #e8edff 70%)", backgroundSize: "200% 100%" }} />
          </div>
        ) : <span style={{ height: 14 }} />}
        <p className="muted" style={{ margin: "0 0 14px", fontSize: 14, lineHeight: 1.45 }}>{text}</p>
        {children}
      </div>
    </>
  );
}

/* ---------- 7. Order tracking ---------- */
export function OrderView({ nav, id }: { nav: Nav; id: string }) {
  const { data, error, reload } = useLoad(`order:${id}`, () => api.order(id));
  const [filled, setFilled] = useState(false);
  useEffect(() => {
    if (!data) return;
    const t = setTimeout(() => setFilled(true), 120); // let the bar grow in after the page appears
    return () => clearTimeout(t);
  }, [data]);
  useEffect(() => {
    const t = setInterval(reload, 8000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (error) return <div className="screen"><div className="error">{error}</div></div>;
  if (!data) return <div className="screen"><div className="shimmer" style={{ height: 300, borderRadius: 26 }} /></div>;
  const v = data.design?.variants.find((x) => x.key === data.variant);
  const idx = STATUS_STEPS.findIndex((s) => s.key === data.status);
  const at = (k: string) => data.history.find((h) => h.status === k)?.at;
  const awaiting = data.status === "awaiting_payment";
  const requested = data.status === "requested";
  return (
    <div className="screen col" style={{ gap: 12 }}>
      <div className="row between" style={{ paddingLeft: 6 }}>
        <span className="small" style={{ fontWeight: 600, color: "var(--muted)" }}>{t("Order {id}", { id: data.id })}{awaiting ? t(" · waiting for payment") : requested ? ` · ${t("request sent")}` : t(" · confirmed")}</span>
        <div className="row">
          <button className="circle" aria-label={t("Share to a Telegram chat")} onClick={() => shareLink(t("My Forma order is being made in Tashkent"))}><Icon name="share" size={20} /></button>
          <button className="circle" aria-label={t("Close")} onClick={() => nav.root({ name: "feed" })}><Icon name="close" size={20} /></button>
        </div>
      </div>
      <h1 className="h1 big rise" style={{ margin: "0 6px" }}>{requested ? <>{t("Thank you!")}<br />{t("We'll call you.")}</> : data.status === "delivered" ? <>{t("Delivered.")}<br />{t("Enjoy it.")}</> : awaiting ? <>{t("Almost")}<br />{t("there.")}</> : <>{t("Your idea is")}<br />{t("being made.")}</>}</h1>
      <div className="col" style={{ gap: 8, padding: "4px 6px 6px" }}>
        <div className="row between small"><span style={{ fontWeight: 600 }}>{awaiting ? t("Waiting for payment") : t(STATUS_STEPS[Math.max(idx, 0)].label)}</span><span className="muted">{data.deliveryDate ? `${data.deliveryDate.slice(8)}.${data.deliveryDate.slice(5, 7)} · ${data.deliveryWindow?.replace("-", " – ") ?? ""}` : t("Arrives tomorrow")}</span></div>
        <div role="progressbar" aria-label={t("Order progress")} aria-valuenow={Math.max(idx, 0) * 25} aria-valuemin={0} aria-valuemax={100} style={{ height: 6, borderRadius: 999, background: "var(--line)", overflow: "hidden" }}>
          <div className="bar-fill" style={{ width: `${filled ? (awaiting ? 4 : 10 + Math.max(idx, 0) * 22.5) : 0}%`, height: "100%", background: "var(--blue)", borderRadius: 999 }} />
        </div>
      </div>
      {requested && (
        <div className="card col" style={{ gap: 6 }}>
          <span style={{ fontWeight: 600 }}>{t("Your order request is in")}</span>
          <span className="small muted" style={{ lineHeight: 1.45 }}>{t("We'll call {phone} to confirm the details and how you'd like to pay. Nothing has been charged.", { phone: data.phone ?? "" })}</span>
        </div>
      )}
      <div className="card row" style={{ gap: 14, padding: 12 }}>
        {v && data.design && <div style={{ width: 84, height: 84, flex: "none", borderRadius: 16, background: bgFor(v.garmentColor), display: "flex", alignItems: "center", justifyContent: "center" }}><div style={{ width: 70 }}><Mockup product={data.design.product} variant={v} /></div></div>}
        <div className="col grow" style={{ gap: 3 }}>
          <span style={{ fontSize: 16, fontWeight: 600 }}>{v ? t(v.name) : t("Design")} {productWord(data.product)}</span>
          <span className="small muted">{t("Size {size} · {qty} pc · {amount} so'm", { size: data.size, qty: data.qty, amount: fmt(data.amount) })}</span>
          <span className="small muted" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t("To {address}", { address: data.address ?? "" })}</span>
        </div>
      </div>
      <ol className="card col stagger" style={{ listStyle: "none", margin: 0, gap: 16, padding: "18px 16px" }}>
        {STATUS_STEPS.map((s, i) => {
          const state = i < idx ? "done" : i === idx ? (s.key === "delivered" ? "done" : "now") : "todo";
          const when = at(s.key);
          return (
            <li key={s.key} className="row" style={{ gap: 14 }}>
              {state === "done" ? <span className="check-pop" style={{ width: 26, height: 26, borderRadius: 999, background: "var(--ink)", color: "var(--on-ink)", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}><Icon name="check" size={14} stroke={2.6} /></span>
                : state === "now" ? <span className="pulse" style={{ width: 26, height: 26, borderRadius: 999, background: "var(--blue)", boxShadow: "0 0 0 5px rgba(47,91,255,.18)", flex: "none" }} />
                : <span style={{ width: 26, height: 26, borderRadius: 999, border: "2px solid #d5d5d0", flex: "none" }} />}
              <div className="col">
                <span style={{ fontSize: 15, fontWeight: state === "now" ? 600 : 500, color: state === "todo" ? "var(--muted)" : "var(--ink)" }}>{t(s.label)}</span>
                <span className="small muted">{when ? new Date(when).toLocaleString(lang === "en" ? [] : lang === "ru" ? "ru-RU" : "uz-Latn-UZ", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" }) : s.key === "delivered" ? t("We'll message you here in Telegram") : ""}</span>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/* ---------- My designs / Orders ---------- */
function LibraryEmpty({ title, text, cta, onCta }: { title: string; text: string; cta: string; onCta: () => void }) {
  const h = [120, 96, 140, 110, 130, 100];
  return (
    <div style={{ position: "relative", marginTop: 4 }}>
      <div aria-hidden="true" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, WebkitMaskImage: "linear-gradient(#000 20%, transparent 85%)", maskImage: "linear-gradient(#000 20%, transparent 85%)" }}>
        {h.map((x, i) => <div key={i} style={{ height: x, borderRadius: 16, background: "var(--soft)", marginTop: i % 3 === 1 ? 16 : 0 }} />)}
      </div>
      <div className="col rise" style={{ position: "absolute", left: 0, right: 0, top: 150, alignItems: "center", textAlign: "center", gap: 6, padding: "0 32px" }}>
        <h1 className="h1" style={{ fontSize: 22, letterSpacing: -0.6 }}>{title}</h1>
        <p className="muted" style={{ margin: 0, fontSize: 14, lineHeight: 1.45 }}>{text}</p>
        <button className="pill" style={{ marginTop: 10, height: 40, fontSize: 14, fontWeight: 600 }} onClick={onCta}>{cta}</button>
      </div>
    </div>
  );
}

export function Mine({ nav, tab: t0 = "designs" }: { nav: Nav; tab?: "designs" | "saved" | "orders" }) {
  const [tab, setTab] = useState(t0);
  const saved = useLoad("saved", api.saved);
  const [chip, setChip] = useState<"all" | Product>("all");
  const designs = useLoad("mine", api.myDesigns);
  const orders = useLoad("orders", api.orders);
  const shown = (designs.data ?? []).filter((d) => chip === "all" || d.product === chip);
  return (
    <div className="screen">
      <div className="row between" style={{ minHeight: 48 }}>
        <div className="row" style={{ gap: 14, paddingLeft: 4 }}>
          {(["designs", "saved", "orders"] as const).map((x) => (
            <button key={x} aria-pressed={tab === x} onClick={() => (haptic(), setTab(x))} style={{ border: "none", background: "none", padding: 0, fontSize: 24, fontWeight: 700, letterSpacing: -0.6, color: tab === x ? "var(--ink)" : "var(--muted)", cursor: "pointer", transition: "color .2s" }}>
              {x === "designs" ? t("Designs") : x === "saved" ? tf("Saved") : t("Orders")}
            </button>
          ))}
        </div>
      </div>
      <Pull onRefresh={() => (tab === "designs" ? designs.refresh() : tab === "saved" ? saved.refresh() : orders.refresh())}>
        {tab === "designs" && (
          <div className="chips" style={{ margin: "12px -12px 14px" }}>
            {(["all", "hoodie", "tee"] as const).map((c) => (
              <button key={c} className={`pill ${chip === c ? "on" : ""}`} aria-pressed={chip === c} onClick={() => setChip(c)}>{t(c === "all" ? "All" : c === "hoodie" ? "Hoodies" : "Tees")}</button>
            ))}
          </div>
        )}
        {tab !== "designs" && <div style={{ height: 14 }} />}
        {tab === "saved" && saved.error && <ErrorState message={saved.error} onRetry={saved.reload} />}
        {tab === "saved" && !saved.error && (!saved.data ? <Skeleton /> : saved.data.length === 0
          ? <LibraryEmpty title={tf("Saved")} text={t("Tap the bookmark on any design to keep it here.")} cta={t("Browse designs")} onCta={() => nav.root({ name: "feed" })} />
          : <Masonry items={saved.data} onOpen={(d, from) => nav.go({ name: "detail", design: d }, from)} />)}
        {tab === "designs" && designs.error && <ErrorState message={designs.error} onRetry={designs.reload} />}
        {tab === "orders" && orders.error && <ErrorState message={orders.error} onRetry={orders.reload} />}
        {tab === "designs" && !designs.error && (!designs.data ? <Skeleton /> : shown.length === 0
          ? <LibraryEmpty title={t("Your designs")} text={t("Everything you design with Forma, saved in one place.")} cta={t("Design something")} onCta={() => nav.present({ name: "create" })} />
          : <Masonry items={shown} onOpen={(d, from) => nav.go({ name: "takes", design: d }, from)} />)}
        {tab === "orders" && !orders.error && (!orders.data ? <div className="shimmer" style={{ height: 120, borderRadius: 22 }} /> : orders.data.length === 0
          ? <LibraryEmpty title={t("Your orders")} text={t("Follow each order here, from the print shop to your door.")} cta={t("Browse designs")} onCta={() => nav.root({ name: "feed" })} />
          : <div className="col stagger" style={{ gap: 10 }}>{orders.data.map((o) => <OrderRow key={o.id} o={o} onOpen={() => nav.go({ name: "order", id: o.id })} />)}</div>)}
      </Pull>
      <BottomNav nav={nav} active="mine" />
    </div>
  );
}

function OrderRow({ o, onOpen }: { o: OrderWithDesign; onOpen: () => void }) {
  const v = o.design?.variants.find((x) => x.key === o.variant);
  const label = t(o.status === "awaiting_payment" ? "Waiting for payment" : STATUS_STEPS.find((s) => s.key === o.status)?.label ?? o.status);
  return (
    <button className="card row" style={{ gap: 14, padding: 12, textAlign: "left", cursor: "pointer", width: "100%" }} onClick={onOpen}>
      {v && o.design && <div style={{ width: 72, height: 72, flex: "none", borderRadius: 16, background: bgFor(v.garmentColor), display: "flex", alignItems: "center", justifyContent: "center" }}><div style={{ width: 58 }}><Mockup product={o.design.product} variant={v} /></div></div>}
      <div className="col grow" style={{ gap: 4 }}>
        <span style={{ alignSelf: "flex-start", height: 24, padding: "0 10px", borderRadius: 999, background: o.status === "delivered" ? "#e7f4ec" : "#e8edff", color: o.status === "delivered" ? "#1c6b3c" : "#1f43d6", fontSize: 12, fontWeight: 600, display: "flex", alignItems: "center" }}>{label}</span>
        <span style={{ fontWeight: 600 }}>{v ? t(v.name) : t("Design")} {productWord(o.product)}</span>
        <span className="small muted">{t("{id} · Size {size} · {amount} so'm", { id: o.id, size: o.size, amount: fmt(o.amount) })}</span>
      </div>
      <Icon name="chev" size={18} stroke={2} />
    </button>
  );
}

/* ---------- Design detail (from the feed) ---------- */
export function Detail({ nav, design }: { nav: Nav; design: Design }) {
  const [vk, setVk] = useState(pickVariant(design).key);
  const v = design.variants.find((x) => x.key === vk) ?? design.variants[0];
  const bar: React.CSSProperties = { position: "absolute", top: "calc(var(--top) + 8px)", left: 12, right: 12, display: "flex", alignItems: "center", gap: 8, zIndex: 2 };
  return (
    <div style={{ minHeight: "100%", display: "flex", flexDirection: "column", background: bgFor(v.garmentColor), transition: "background .3s ease" }}>
      <div style={bar}>
        <button className="circle" aria-label={t("Back")} onClick={nav.back}><Icon name="back" size={20} stroke={2} /></button>
        <span className="title grow" style={{ textAlign: "center", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{t(v.name)} {productWord(design.product)}</span>
        <button className="circle" aria-label={t("View in 3D")} onClick={() => nav.go({ name: "view3d", design, variant: v.key })} style={{ fontWeight: 700, fontSize: 13 }}>3D</button>
        <SaveButton design={design} />
      </div>
      <div className="grow col" style={{ alignItems: "center", justifyContent: "center", padding: "calc(var(--top) + 72px) 24px 12px", gap: 14 }}>
        <button aria-label={t("Zoom in")} onClick={() => openZoom({ product: design.product, variant: v })} className="float" key={v.key} style={{ width: "min(78vw, 320px)", padding: 0, border: "none", background: "none", cursor: "zoom-in" }}><div className="swap"><Mockup product={design.product} variant={v} /></div></button>
        <p className="small" style={{ margin: 0, maxWidth: 320, textAlign: "center", lineHeight: 1.45, color: "var(--text2)" }}>{t(v.description)}</p>
        {design.variants.length > 1 && (
          <div className="row" style={{ gap: 10 }}>
            {design.variants.map((x) => (
              <button key={x.key} aria-label={t(x.name)} aria-pressed={x.key === v.key} onClick={() => (haptic(), setVk(x.key))} style={{ width: 34, height: 34, borderRadius: 999, background: x.garmentColor, border: "1px solid rgba(128,128,128,.45)", boxShadow: x.key === v.key ? "0 0 0 3px var(--bg), 0 0 0 5px var(--ink)" : "none", cursor: "pointer" }} />
            ))}
          </div>
        )}
      </div>
      {design.userId > 0 && <div style={{ padding: "8px 12px 0" }}><PublishButton design={design} /></div>}
      <div className="row" style={{ gap: 8, padding: "12px 12px calc(var(--bottom) + 12px)" }}>
        <button className="circle" aria-label={t("Remix this design")} style={{ width: 56, height: 56 }} onClick={() => nav.present({ name: "create", prompt: t(design.prompt), product: design.product })}><Icon name="remix" size={20} stroke={2} /></button>
        <button className="btn grow" onClick={() => nav.go({ name: "make", design, variant: v.key })}>{t("Order this")}</button>
      </div>
    </div>
  );
}

/* ---------- 3D view ---------- */
export function View3D({ nav, design, variant }: { nav: Nav; design: Design; variant: Variant["key"] }) {
  const v = design.variants.find((x) => x.key === variant) ?? design.variants[0];
  const me = useLoad("me", api.me);
  const [auto, setAuto] = useState(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  // The angle lives in a ref and is written straight to the turntable, so turning
  // never re-renders the two garment drawings.
  const angle = useRef(0);
  const spinner = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const model = useRef<{ setAngle(d: number): void; setZoom(z: number): void } | null>(null);
  // "3d": the real model is showing; "flat": WebGL failed, so the two photos flip instead
  const [mode, setMode] = useState<"loading" | "3d" | "flat">("loading");
  const turn = (a: number) => {
    angle.current = a;
    model.current?.setAngle(a);
    if (spinner.current) spinner.current.style.transform = `scale(${zoom.current}) rotateY(${a}deg)`;
  };
  useEffect(() => {
    let gone = false;
    let dispose = () => {};
    import("./garment3d")
      .then(({ mountGarment }) => mountGarment(stage.current!, design.product, v))
      .then((m) => {
        if (gone) return m.dispose();
        model.current = m;
        dispose = m.dispose;
        m.setAngle(angle.current);
        m.setZoom(zoom.current);
        setMode("3d");
      })
      .catch((e) => (console.warn("3D view", e), !gone && setMode("flat")));
    return () => {
      gone = true;
      model.current = null;
      dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [design.id, v.key]);
  const dragFrom = useRef<{ x: number; a: number } | null>(null);
  const fingers = useRef(new Map<number, string>());
  const pinchFrom = useRef<{ d: number; z: number } | null>(null);
  const zoom = useRef(1);
  const spread = () => {
    const [a, b] = [...fingers.current.values()].map((p) => p.split(",").map(Number));
    return Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
  };
  const setZoom3d = (z: number) => {
    zoom.current = Math.min(3, Math.max(1, z));
    model.current?.setZoom(zoom.current);
    if (spinner.current) spinner.current.style.transform = `scale(${zoom.current}) rotateY(${angle.current}deg)`;
  };
  useEffect(() => {
    if (!auto) return;
    let raf = 0;
    let last = performance.now();
    const step = (t: number) => {
      turn((angle.current + (t - last) * 0.04) % 360);
      last = t;
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [auto]);
  const face = (side: "front" | "back"): React.CSSProperties => ({ position: "absolute", inset: 0, backfaceVisibility: "hidden", WebkitBackfaceVisibility: "hidden", transform: side === "back" ? "rotateY(180deg)" : undefined });
  return (
    <div className="screen col" style={{ background: bgFor(v.garmentColor), minHeight: "100%", paddingBottom: "calc(var(--bottom) + 16px)" }}>
      <div className="row between">
        <button className="circle" aria-label={t("Close 3D view")} onClick={nav.back}><Icon name="close" size={20} /></button>
        <span className="glasschip row" style={{ gap: 8 }}><Icon name="box" size={16} stroke={2} />{t("3D view")}</span>
        <button className="circle" aria-label={t("Share")} onClick={() => shareLink(t("Look at this on Forma"))}><Icon name="share" size={20} /></button>
      </div>
      <div
        className="grow col"
        style={{ alignItems: "center", justifyContent: "center", touchAction: "none", cursor: "grab" }}
        // one finger turns it; two fingers pinch to zoom in on the print
        onPointerDown={(e) => {
          setAuto(false);
          try {
            (e.currentTarget as Element).setPointerCapture(e.pointerId);
          } catch {
            /* not a live pointer */
          }
          fingers.current.set(e.pointerId, e.clientX + "," + e.clientY);
          dragFrom.current = fingers.current.size === 1 ? { x: e.clientX, a: angle.current } : null;
          pinchFrom.current = fingers.current.size === 2 ? { d: spread(), z: zoom.current } : null;
        }}
        onPointerMove={(e) => {
          if (!fingers.current.has(e.pointerId)) return;
          fingers.current.set(e.pointerId, e.clientX + "," + e.clientY);
          if (pinchFrom.current) setZoom3d((pinchFrom.current.z * spread()) / pinchFrom.current.d);
          else if (dragFrom.current) turn(dragFrom.current.a + ((e.clientX - dragFrom.current.x) * 0.8) / zoom.current);
        }}
        onPointerUp={(e) => {
          fingers.current.delete(e.pointerId);
          pinchFrom.current = null;
          dragFrom.current = null;
        }}
        onPointerCancel={(e) => (fingers.current.delete(e.pointerId), (pinchFrom.current = null), (dragFrom.current = null))}
        onWheel={(e) => setZoom3d(zoom.current * Math.exp(-e.deltaY / 300))}
      >
        <div style={{ position: "relative", width: "min(92vw, 380px)", height: "min(92vw, 380px)" }}>
          <div ref={stage} aria-hidden={mode !== "3d"} style={{ position: "absolute", inset: 0, opacity: mode === "3d" ? 1 : 0, transition: "opacity .4s ease" }} />
          {mode === "loading" && <div className="shimmer" style={{ position: "absolute", inset: "18%", borderRadius: 40 }} />}
          {mode === "flat" && (
            <div style={{ perspective: 1100, position: "absolute", inset: "8%" }}>
              <div ref={spinner} style={{ position: "relative", width: "100%", height: "100%", transformStyle: "preserve-3d", transform: `rotateY(${angle.current}deg)`, willChange: "transform" }}>
                <div style={face("front")}><Mockup product={design.product} variant={v} side="front" /></div>
                <div style={face("back")}><Mockup product={design.product} variant={v} side="back" /></div>
              </div>
            </div>
          )}
        </div>
        <span aria-hidden="true" style={{ marginTop: 26, width: 180, height: 22, borderRadius: "50%", background: "radial-gradient(closest-side, rgba(14,15,16,.22), rgba(14,15,16,0))" }} />
        <span className="small row" style={{ gap: 8, marginTop: 18, color: "var(--text2)" }}><Icon name="remix" size={16} stroke={2} />{t("Drag to turn it around")} · {zt("Pinch to zoom in")}</span>
      </div>
      <div className="col" style={{ gap: 12 }}>
        <div className="glasschip row" style={{ alignSelf: "center", padding: 4, gap: 4 }}>
          <button aria-pressed={auto} onClick={() => setAuto(!auto)} style={{ height: 40, padding: "0 16px", borderRadius: 999, border: "none", background: auto ? "var(--ink)" : "transparent", color: auto ? "var(--bg)" : "var(--ink)", fontWeight: 600, cursor: "pointer" }}>{t("Auto-turn")}</button>
          <button onClick={() => (setAuto(false), turn(0))} style={{ height: 40, padding: "0 16px", borderRadius: 999, border: "none", background: "transparent", color: "var(--ink)", fontWeight: 500, cursor: "pointer" }}>{t("Front")}</button>
          <button onClick={() => (setAuto(false), turn(180))} style={{ height: 40, padding: "0 16px", borderRadius: 999, border: "none", background: "transparent", color: "var(--ink)", fontWeight: 500, cursor: "pointer" }}>{t("Back side")}</button>
        </div>
        <div className="card row" style={{ gap: 8, padding: "10px 10px 10px 16px", borderRadius: 26 }}>
          <div className="col grow">
            <span style={{ fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{t(v.name)} {productWord(design.product)}</span>
            <span className="small muted">{me.data ? fmt(me.data.prices[design.product]) : "…"} {t("so'm")}</span>
          </div>
          <button className="btn" style={{ height: 52 }} onClick={() => nav.go({ name: "make", design, variant: v.key })}>{t("Order this")}</button>
        </div>
      </div>
    </div>
  );
}

// The person's own message in the chat, with a Copy button under it (like ChatGPT).
async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Older Telegram webviews: fall back to a hidden textarea.
    const a = document.createElement("textarea");
    a.value = text;
    a.setAttribute("readonly", "");
    a.style.cssText = "position:fixed;opacity:0;top:0";
    document.body.appendChild(a);
    a.select();
    document.execCommand("copy");
    a.remove();
  }
}

function UserMsg({ text, still }: { text: string; still?: boolean }) {
  const [done, setDone] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async () => {
    await copyText(text);
    haptic("success");
    setDone(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setDone(false), 1600);
  };
  return (
    <div className={"col user-msg" + (still ? "" : " msg-in")}>
      <p className="bubble">{text}</p>
      <button className="msg-act" aria-label={t("Copy prompt")} onClick={copy}>
        <Icon name={done ? "check" : "copy"} size={15} stroke={2} />
        <span>{t(done ? "Copied" : "Copy")}</span>
      </button>
    </div>
  );
}

// Put your design on the public feed, with your first name on it, or take it off again.
function PublishButton({ design }: { design: Design }) {
  const [on, setOn] = useState(!!design.published);
  const [busy, setBusy] = useState(false);
  const flip = async () => {
    haptic();
    setBusy(true);
    try {
      const d = await api.publish(design.id, !on);
      setOn(!!d.published);
      design.published = d.published;
      toast(d.published ? t("Published. Everyone can see it on the feed.") : t("Taken off the feed."), "ok");
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <button className="pill" disabled={busy} aria-pressed={on} onClick={flip} style={{ alignSelf: "stretch", justifyContent: "center", height: 44, gap: 8, fontWeight: 600 }}>
      {on ? <Icon name="check" size={16} stroke={2.4} /> : <Icon name="share" size={16} stroke={2} />}
      {on ? t("On the feed · take it off") : t("Publish to the feed")}
    </button>
  );
}
