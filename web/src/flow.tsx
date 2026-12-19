// Saving designs, and the order steps after "Order this":
//   1. the garment (Make screen), 2. delivery: a pin on the map, address, phone,
//   day and time, 3. review, then the order request goes in. No payment: the
//   team calls to confirm.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Design, Variant } from "../../shared/types";
import { api, fmt, type OrderDraft } from "./api";
import { Icon, Mockup, bgFor, blankName } from "./ui";
import { haptic, tg } from "./tg";
import { lang, t, productLabel } from "./i18n";
import { toast } from "./overlay";
import { printsSummary } from "./placer";
import type { Nav } from "./screens";

const W: Record<string, [ru: string, uz: string]> = {
  "Save": ["Сохранить", "Saqlash"],
  "Saved": ["Сохранено", "Saqlangan"],
  "Saved to your designs": ["Сохранено в ваших дизайнах", "Dizaynlaringizga saqlandi"],
  "Removed from saved": ["Убрано из сохранённых", "Saqlanganlardan olindi"],
  "Delivery": ["Доставка", "Yetkazish"],
  "Step {n} of 3": ["Шаг {n} из 3", "{n}-qadam, jami 3"],
  "Where should we bring it?": ["Куда привезти?", "Qayerga olib boramiz?"],
  "Move the map to put the pin on your door.": ["Двигайте карту, чтобы поставить метку у вашей двери.", "Belgini eshigingizga qo'yish uchun xaritani suring."],
  "Use my location": ["Моё местоположение", "Mening joylashuvim"],
  "Finding you…": ["Ищем вас…", "Sizni qidiryapmiz…"],
  "Couldn't get your location. Move the map instead.": ["Не удалось определить место. Передвиньте карту.", "Joylashuvni aniqlab bo'lmadi. Xaritani suring."],
  "Address": ["Адрес", "Manzil"],
  "Street, house": ["Улица, дом", "Ko'cha, uy"],
  "Flat, entrance, floor, landmark": ["Квартира, подъезд, этаж, ориентир", "Xonadon, kirish, qavat, mo'ljal"],
  "Phone": ["Телефон", "Telefon"],
  "Use my Telegram number": ["Номер из Telegram", "Telegram raqamim"],
  "When should we deliver?": ["Когда доставить?", "Qachon yetkazamiz?"],
  "Tomorrow": ["Завтра", "Ertaga"],
  "Continue": ["Продолжить", "Davom etish"],
  "Review your order": ["Проверьте заказ", "Buyurtmani tekshiring"],
  "Edit": ["Изменить", "O'zgartirish"],
  "Garment": ["Одежда", "Kiyim"],
  "Print": ["Печать", "Bosma"],
  "Size and quantity": ["Размер и количество", "O'lcham va soni"],
  "Price": ["Цена", "Narx"],
  "No payment now. We'll call you to confirm the order and how you'd like to pay.": [
    "Сейчас платить не нужно. Мы позвоним, чтобы подтвердить заказ и способ оплаты.",
    "Hozir to'lov shart emas. Buyurtmani va to'lov usulini tasdiqlash uchun qo'ng'iroq qilamiz.",
  ],
  "Send order": ["Отправить заказ", "Buyurtmani yuborish"],
  "Sending…": ["Отправляем…", "Yuborilmoqda…"],
  "Add the address and your phone.": ["Добавьте адрес и телефон.", "Manzil va telefonni qo'shing."],
  "Pick a delivery time.": ["Выберите время доставки.", "Yetkazish vaqtini tanlang."],
  "Write your street and house, or move the pin.": ["Укажите улицу и дом или передвиньте метку.", "Ko‘cha va uyni yozing yoki belgini suring."],
  "Add your phone number so we can call you.": ["Добавьте номер телефона, чтобы мы могли позвонить.", "Qo‘ng‘iroq qilishimiz uchun telefon raqamingizni yozing."],
  "That number looks too short.": ["Номер слишком короткий.", "Raqam juda qisqa."],
  "Still needed: {list}": ["Ещё нужно: {list}", "Yana kerak: {list}"],
  "address": ["адрес", "manzil"],
  "phone": ["телефон", "telefon"],
  "delivery time": ["время доставки", "yetkazish vaqti"],
  "{n} pc": ["{n} шт.", "{n} dona"],
  "Pin on the map": ["Метка на карте", "Xaritadagi belgi"],
};
export function tf(s: string, vars?: Record<string, string | number>) {
  let out = lang === "en" ? s : (W[s]?.[lang === "ru" ? 0 : 1] ?? s);
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(String(v));
  return out;
}

/* ---------- Saved designs ---------- */

let savedIds: string[] | null = null;
const savedListeners = new Set<() => void>();
const emitSaved = () => savedListeners.forEach((l) => l());
let loading: Promise<void> | null = null;
function loadSaved() {
  loading ??= api.saved().then((ds) => ((savedIds = ds.map((d) => d.id)), emitSaved())).catch(() => undefined);
  return loading;
}
export function useSaved(id: string) {
  const ids = useSyncExternalStore((l) => (savedListeners.add(l), () => savedListeners.delete(l)), () => savedIds);
  useEffect(() => void loadSaved(), []);
  return !!ids?.includes(id);
}
export async function toggleSaved(id: string, on: boolean) {
  const before = savedIds ?? [];
  savedIds = on ? [id, ...before.filter((x) => x !== id)] : before.filter((x) => x !== id);
  emitSaved();
  haptic(on ? "success" : "light");
  try {
    savedIds = (await api.setSaved(id, on)).ids;
    emitSaved();
    toast(tf(on ? "Saved to your designs" : "Removed from saved"), "ok");
  } catch (e) {
    savedIds = before;
    emitSaved();
    toast((e as Error).message, "warn");
  }
}
export const resetSavedCache = () => ((loading = null), loadSaved());

// The bookmark: a circle button, filled when saved.
export function SaveButton({ design, size = 48, style }: { design: Design; size?: number; style?: React.CSSProperties }) {
  const on = useSaved(design.id);
  return (
    <button className="circle" aria-label={tf(on ? "Saved" : "Save")} aria-pressed={on} onClick={() => toggleSaved(design.id, !on)} style={{ width: size, height: size, flex: "none", ...style }}>
      <svg aria-hidden="true" width={20} height={20} viewBox="0 0 24 24" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round"><path d="M6 4h12v17l-6-4-6 4Z" /></svg>
    </button>
  );
}

/* ---------- Step 2: delivery ---------- */

const TASHKENT = { lat: 41.3111, lng: 69.2797 };
const WINDOWS = ["10:00-13:00", "13:00-16:00", "16:00-19:00", "19:00-22:00"];

// The next few days in Tashkent time, starting tomorrow.
function nextDays(n = 4) {
  const now = new Date(Date.now() + 5 * 3600_000); // UTC+5
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + i + 1));
    const iso = d.toISOString().slice(0, 10);
    const loc = lang === "en" ? "en-GB" : lang === "ru" ? "ru-RU" : "uz-Latn-UZ";
    const day = d.toLocaleDateString(loc, { weekday: "short", timeZone: "UTC" });
    const date = d.toLocaleDateString(loc, { day: "numeric", month: "short", timeZone: "UTC" });
    return { iso, top: i === 0 ? tf("Tomorrow") : day, date };
  });
}

type Saved = { phone: string; address: string; addressNote: string; location?: { lat: number; lng: number } };
const remembered = (): Saved => {
  try {
    return { phone: "", address: "", addressNote: "", ...JSON.parse(localStorage.getItem("forma.delivery") ?? "{}") };
  } catch {
    return { phone: localStorage.getItem("forma.phone") ?? "", address: localStorage.getItem("forma.address") ?? "", addressNote: "" };
  }
};

// The map: you move the map, the pin stays in the middle (like a taxi app).
function PinMap({ at, onMove, flyTo }: { at: { lat: number; lng: number }; onMove: (p: { lat: number; lng: number }) => void; flyTo: { lat: number; lng: number; n: number } | null }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<import("leaflet").Map | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let gone = false;
    Promise.all([import("leaflet"), import("leaflet/dist/leaflet.css")])
      .then(([L]) => {
        if (gone || !box.current) return;
        const m = L.map(box.current, { zoomControl: false, attributionControl: true }).setView([at.lat, at.lng], at === TASHKENT ? 12 : 16);
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(m);
        m.on("moveend", () => {
          const c = m.getCenter();
          onMove({ lat: +c.lat.toFixed(6), lng: +c.lng.toFixed(6) });
        });
        map.current = m;
      })
      .catch(() => setFailed(true));
    return () => {
      gone = true;
      map.current?.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (flyTo && map.current) map.current.flyTo([flyTo.lat, flyTo.lng], 17, { duration: 0.8 });
  }, [flyTo]);
  return (
    <div style={{ position: "relative", height: 260, borderRadius: 22, overflow: "hidden", background: "var(--soft)", border: "1px solid var(--line)" }}>
      <div ref={box} style={{ position: "absolute", inset: 0 }} aria-label={tf("Pin on the map")} role="application" />
      {failed && <p className="small muted" style={{ position: "absolute", inset: 0, margin: 0, display: "grid", placeItems: "center", padding: 20, textAlign: "center" }}>{t("Couldn't load this.")}</p>}
      {/* the pin, always in the middle */}
      <svg aria-hidden="true" width="40" height="52" viewBox="0 0 40 52" style={{ position: "absolute", left: "50%", top: "50%", transform: "translate(-50%, -100%)", zIndex: 500, pointerEvents: "none", filter: "drop-shadow(0 6px 8px rgba(0,0,0,.3))" }}>
        <path d="M20 2C10 2 3 9.6 3 19c0 12 17 31 17 31s17-19 17-31C37 9.6 30 2 20 2Z" fill="#0E0F10" />
        <circle cx="20" cy="19" r="7" fill="#fff" />
      </svg>
    </div>
  );
}

export function Delivery({ nav, design, variant, draft }: { nav: Nav; design: Design; variant: Variant["key"]; draft: Omit<OrderDraft, "phone" | "address"> }) {
  const mem = useRef(remembered()).current;
  const [loc, setLoc] = useState(mem.location ?? TASHKENT);
  const [fly, setFly] = useState<{ lat: number; lng: number; n: number } | null>(null);
  const [finding, setFinding] = useState(false);
  const [address, setAddress] = useState(mem.address);
  const [note, setNote] = useState(mem.addressNote);
  const [phone, setPhone] = useState(mem.phone);
  const days = useRef(nextDays()).current;
  const [day, setDay] = useState(days[0].iso);
  const [win, setWin] = useState<string | null>(null);
  const typed = useRef(!!mem.address); // the person typed an address: don't overwrite it from the map
  // After the first Continue, every missing field says so right where it is.
  const [tried, setTried] = useState(false);
  const digits = phone.replace(/\D/g, "").length;
  const problems = {
    address: address.trim().length < 5 ? tf("Write your street and house, or move the pin.") : null,
    phone: digits === 0 ? tf("Add your phone number so we can call you.") : digits < 9 ? tf("That number looks too short.") : null,
    time: win ? null : tf("Pick a delivery time."),
  };
  const missing = (["address", "phone", "time"] as const).filter((k) => problems[k]);
  const show = (k: keyof typeof problems) => tried && problems[k];

  // Fill the address from the pin (OpenStreetMap), unless they typed their own.
  useEffect(() => {
    if (loc === TASHKENT || typed.current) return;
    const ctl = new AbortController();
    const tm = setTimeout(() => {
      fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&lat=${loc.lat}&lon=${loc.lng}&accept-language=${lang}`, { signal: ctl.signal })
        .then((r) => r.json())
        .then((j) => {
          const a = j.address ?? {};
          const line = [a.road ?? a.pedestrian ?? a.neighbourhood, a.house_number].filter(Boolean).join(", ") || String(j.display_name ?? "").split(",").slice(0, 2).join(",");
          if (line && !typed.current) setAddress(line);
        })
        .catch(() => undefined);
    }, 600);
    return () => (clearTimeout(tm), ctl.abort());
  }, [loc]);

  function locate() {
    haptic();
    setFinding(true);
    const done = (lat: number, lng: number) => {
      setFinding(false);
      typed.current = false;
      setLoc({ lat, lng });
      setFly({ lat, lng, n: Date.now() });
    };
    const browser = () =>
      navigator.geolocation
        ? navigator.geolocation.getCurrentPosition((p) => done(p.coords.latitude, p.coords.longitude), () => (setFinding(false), toast(tf("Couldn't get your location. Move the map instead."), "warn")), { enableHighAccuracy: true, timeout: 10000 })
        : (setFinding(false), toast(tf("Couldn't get your location. Move the map instead."), "warn"));
    const lm = tg?.isVersionAtLeast("8.0") ? tg.LocationManager : undefined;
    if (!lm) return browser();
    const ask = () => (lm.isLocationAvailable ? lm.getLocation((l) => (l ? done(l.latitude, l.longitude) : browser())) : browser());
    lm.isInited ? ask() : lm.init(ask);
  }

  function telegramPhone() {
    tg?.requestContact?.((ok, res) => {
      const n = res?.responseUnsafe?.contact?.phone_number;
      if (ok && n) setPhone(n.startsWith("+") ? n : `+${n}`);
    });
  }

  function next() {
    if (missing.length) {
      setTried(true);
      haptic("error");
      toast(tf("Still needed: {list}", { list: missing.map((k) => tf(k === "time" ? "delivery time" : k)).join(", ") }), "warn");
      document.getElementById(`need-${missing[0]}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    const saved: Saved = { phone: phone.trim(), address: address.trim(), addressNote: note.trim(), ...(loc !== TASHKENT ? { location: loc } : {}) };
    localStorage.setItem("forma.delivery", JSON.stringify(saved));
    haptic();
    nav.go({
      name: "review",
      design,
      variant,
      draft: { ...draft, phone: saved.phone, address: saved.address, ...(saved.addressNote ? { addressNote: saved.addressNote } : {}), ...(saved.location ? { location: saved.location } : {}), deliveryDate: day, deliveryWindow: win ?? undefined },
    });
  }

  const chip = (on: boolean): React.CSSProperties => (on ? { background: "var(--ink)", color: "var(--on-ink)", borderColor: "var(--ink)" } : {});
  return (
    <div className="screen" style={{ paddingBottom: 140 }}>
      <div className="row between">
        <button className="circle" aria-label={t("Back")} onClick={nav.back}><Icon name="back" size={20} stroke={2} /></button>
        <span className="title">{tf("Delivery")}</span>
        <span className="small muted" style={{ width: 48, textAlign: "right" }}>2/3</span>
      </div>
      <div className="col" style={{ gap: 18, padding: "14px 6px 0" }}>
        <div className="col" style={{ gap: 4 }}>
          <h1 className="h1" style={{ margin: 0 }}>{tf("Where should we bring it?")}</h1>
          <p className="small muted" style={{ margin: 0 }}>{tf("Move the map to put the pin on your door.")}</p>
        </div>
        <PinMap at={loc} flyTo={fly} onMove={(p) => setLoc(p)} />
        <button className="pill" style={{ alignSelf: "flex-start", height: 40, gap: 8 }} onClick={locate} disabled={finding}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></svg>
          {finding ? tf("Finding you…") : tf("Use my location")}
        </button>
        <div className="col" id="need-address" style={{ gap: 8 }}>
          <label className="label" htmlFor="addr">{tf("Address")}</label>
          <input id="addr" className={"field" + (show("address") ? " field-bad" : "")} aria-invalid={!!show("address")} autoComplete="street-address" placeholder={tf("Street, house")} value={address} onChange={(e) => ((typed.current = true), setAddress(e.target.value))} />
          <input className="field" aria-label={tf("Flat, entrance, floor, landmark")} placeholder={tf("Flat, entrance, floor, landmark")} value={note} onChange={(e) => setNote(e.target.value)} />
          {show("address") && <p className="need" role="alert">{problems.address}</p>}
        </div>
        <div className="col" id="need-phone" style={{ gap: 8 }}>
          <label className="label" htmlFor="tel">{tf("Phone")}</label>
          <input id="tel" className={"field" + (show("phone") ? " field-bad" : "")} aria-invalid={!!show("phone")} type="tel" inputMode="tel" autoComplete="tel" placeholder="+998 90 123 45 67" value={phone} onChange={(e) => setPhone(e.target.value)} />
          {tg?.requestContact && <button className="linkbtn" style={{ alignSelf: "flex-start" }} onClick={telegramPhone}>{tf("Use my Telegram number")}</button>}
          {show("phone") && <p className="need" role="alert">{problems.phone}</p>}
        </div>
        <div className="col" id="need-time" style={{ gap: 10 }}>
          <span className="label">{tf("When should we deliver?")}</span>
          <div className="row" style={{ gap: 8, overflowX: "auto", margin: "0 -18px", padding: "0 18px" }}>
            {days.map((d) => (
              <button key={d.iso} aria-pressed={day === d.iso} onClick={() => (haptic(), setDay(d.iso))} className="pill col"
                style={{ height: 58, minWidth: 84, gap: 0, borderRadius: 18, justifyContent: "center", ...chip(day === d.iso) }}>
                <span style={{ fontWeight: 600, fontSize: 14 }}>{d.top}</span><span style={{ fontSize: 12, opacity: 0.75 }}>{d.date}</span>
              </button>
            ))}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            {WINDOWS.map((w) => (
              <button key={w} aria-pressed={win === w} onClick={() => (haptic(), setWin(w))} className="pill" style={{ height: 44, justifyContent: "center", ...(show("time") ? { borderColor: "var(--bad, #d93025)" } : {}), ...chip(win === w) }}>{w.replace("-", " – ")}</button>
            ))}
          </div>
          {show("time") && <p className="need" role="alert">{problems.time}</p>}
        </div>
      </div>
      <div className="bottom col" style={{ gap: 8 }}>
        {tried && missing.length > 0 && <p className="need" style={{ textAlign: "center" }}>{tf("Still needed: {list}", { list: missing.map((k) => tf(k === "time" ? "delivery time" : k)).join(", ") })}</p>}
        <button className="btn" style={{ width: "100%" }} onClick={next}>{tf("Continue")}</button>
      </div>
    </div>
  );
}

/* ---------- Step 3: review, then the order request goes in ---------- */

export function Review({ nav, design, variant, draft }: { nav: Nav; design: Design; variant: Variant["key"]; draft: OrderDraft }) {
  const v = design.variants.find((x) => x.key === variant) ?? design.variants[0];
  const me = useRef(api.me()).current;
  const [price, setPrice] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => void me.then((m) => setPrice(m.prices[design.product])).catch(() => undefined), [me, design.product]);
  const plain = design.brief.print === "No print";
  const day = nextDays(6).find((d) => d.iso === draft.deliveryDate);

  async function send() {
    setBusy(true);
    try {
      const { order } = await api.createOrder(draft);
      haptic("success");
      nav.root({ name: "order", id: order.id });
    } catch (e) {
      setBusy(false);
      toast((e as Error).message, "warn");
    }
  }

  // back two steps, to the garment (each step back finishes its slide first)
  const toGarment = () => (nav.back(), setTimeout(nav.back, 360));
  const row = (label: string, value: React.ReactNode, edit?: () => void) => (
    <div className="row between" style={{ alignItems: "flex-start", gap: 12, padding: "12px 0", borderTop: "1px solid var(--line)" }}>
      <div className="col" style={{ gap: 2, minWidth: 0 }}>
        <span className="small muted">{label}</span>
        <span style={{ fontSize: 15 }}>{value}</span>
      </div>
      {edit && <button className="linkbtn" style={{ flex: "none" }} onClick={edit}>{tf("Edit")}</button>}
    </div>
  );
  return (
    <div className="screen" style={{ paddingBottom: 180 }}>
      <div className="row between">
        <button className="circle" aria-label={t("Back")} onClick={nav.back}><Icon name="back" size={20} stroke={2} /></button>
        <span className="title">{tf("Review your order")}</span>
        <span className="small muted" style={{ width: 48, textAlign: "right" }}>3/3</span>
      </div>
      <div className="row" style={{ gap: 14, marginTop: 16, padding: 12, borderRadius: 24, background: bgFor(v.garmentColor) }}>
        <div style={{ width: 96, flex: "none" }}><Mockup product={design.product} variant={v} prints={plain ? undefined : draft.prints} /></div>
        <div className="col" style={{ gap: 4, minWidth: 0 }}>
          <span style={{ fontWeight: 700, fontSize: 17 }}>{t(v.name)}</span>
          <span className="small" style={{ color: "var(--text2)" }}>{productLabel(design.product)} · {t(blankName(v.garmentColor))}</span>
        </div>
      </div>
      <div className="col" style={{ padding: "8px 6px 0" }}>
        {row(tf("Size and quantity"), `${draft.size} · ${tf("{n} pc", { n: draft.qty })}`, toGarment)}
        {!plain && row(tf("Print"), printsSummary(design, v, draft.prints ?? []), toGarment)}
        {row(tf("Delivery"), `${day ? `${day.top}, ${day.date}` : draft.deliveryDate} · ${draft.deliveryWindow?.replace("-", " – ")}`, () => nav.back())}
        {row(tf("Address"), <>{draft.address}{draft.addressNote && <><br /><span className="small muted">{draft.addressNote}</span></>}</>, () => nav.back())}
        {row(tf("Phone"), draft.phone, () => nav.back())}
        {row(tf("Price"), price ? `${fmt(price * draft.qty)} ${t("so'm")}` : "…")}
      </div>
      <div className="card row" style={{ gap: 10, marginTop: 8, alignItems: "flex-start" }}>
        <Icon name="check" size={18} stroke={2.2} />
        <span className="small" style={{ lineHeight: 1.45 }}>{tf("No payment now. We'll call you to confirm the order and how you'd like to pay.")}</span>
      </div>
      <div className="bottom">
        <button className="btn" style={{ width: "100%" }} disabled={busy} onClick={send}>{busy ? tf("Sending…") : tf("Send order")}</button>
      </div>
    </div>
  );
}
