import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { tg, haptic } from "./tg";
import { Toaster } from "./overlay";
import { Onboarding, needsOnboarding } from "./onboarding";
import { Placer } from "./placer";
import { Delivery, Review } from "./flow";
import { t } from "./i18n";
import { api } from "./api";
import { Feed, Create, Generating, Takes, Make, OrderView, Mine, Detail, Search, View3D, Plan, type Route, type Nav } from "./screens";

function initialRoute(): Route {
  const q = new URLSearchParams(location.search);
  const order = q.get("order") ?? (tg?.initDataUnsafe?.start_param?.startsWith("order_") ? tg.initDataUnsafe.start_param.slice(6) : null);
  return order ? { name: "order", id: order } : { name: "feed" };
}

// Every open screen is a full-screen layer with its own scroll, like a native
// navigation stack. Layers under the top stay alive, so going back is instant
// and keeps their data and scroll position.
interface Layer {
  id: number;
  route: Route;
  anim: "push" | "fade" | "none" | "modal" | "zoom";
  from?: { top: number; left: number; width: number; height: number }; // card the page zooms out of
}

let nextId = 1;
const layer = (route: Route, anim: Layer["anim"], from?: Layer["from"]): Layer => ({ id: nextId++, route, anim, from });
const DURATION = 300;
const EDGE = 24; // px from the left edge where a back swipe can start

type Rect = NonNullable<Layer["from"]>;
type Pull = { dx: number; dy: number };

const OPEN_MS = 440;
const CLOSE_MS = 360;
const CURVE = "cubic-bezier(.32,.72,0,1)"; // fast start, long soft landing
const RADIUS = 22; // corner radius of the feed cards

// Full-screen layer placed exactly over a card: scaled down to the card's width,
// clipped to its height, with the card's rounded corners.
function overCard(r: Rect, W: number, H: number): React.CSSProperties {
  const s = r.width / W;
  return {
    transformOrigin: "0 0",
    transform: `translate(${r.left}px, ${r.top}px) scale(${s})`,
    clipPath: `inset(0px 0px ${Math.max(0, H - r.height / s)}px 0px round ${RADIUS / s}px)`,
  };
}
const FULL: React.CSSProperties = { transformOrigin: "0 0", transform: "translate(0px, 0px) scale(1)", clipPath: "inset(0px 0px 0px 0px round 0px)" };

export default function App() {
  const [stack, setStack] = useState<Layer[]>(() => [layer(initialRoute(), "none")]);
  const [leaving, setLeaving] = useState<{ id: number; to?: Rect; slide: boolean } | null>(null);
  const [drag, setDrag] = useState<number | null>(null); // back-swipe distance in px
  const [pull, setPull] = useState<Pull | null>(null); // pull-down-to-close offset
  const [entered, setEntered] = useState<Set<number>>(() => new Set());
  const stackRef = useRef(stack);
  stackRef.current = stack;
  const leavingRef = useRef(leaving);
  leavingRef.current = leaving;
  const dragRef = useRef(drag);
  dragRef.current = drag;

  // Register the Telegram user with the server as soon as the app opens.
  // Outside Telegram (a plain browser) there is no one to register.
  useEffect(() => {
    if (tg || import.meta.env.DEV) api.hello().catch(() => undefined);
  }, []);

  const [onboard, setOnboard] = useState(needsOnboarding);
  const [splash, setSplash] = useState<"on" | "out" | "off">("on");
  useEffect(() => {
    const a = setTimeout(() => setSplash("out"), 1400);
    const b = setTimeout(() => setSplash("off"), 1800);
    return () => (clearTimeout(a), clearTimeout(b));
  }, []);

  // A zoom layer first renders over its card, then on the next frame grows to full screen.
  const topLayer = stack[stack.length - 1];
  useEffect(() => {
    if (topLayer.anim !== "zoom" || entered.has(topLayer.id)) return;
    let b = 0;
    const a = requestAnimationFrame(() => (b = requestAnimationFrame(() => setEntered((s) => new Set(s).add(topLayer.id)))));
    return () => (cancelAnimationFrame(a), cancelAnimationFrame(b));
  }, [topLayer, entered]);

  const back = useCallback(() => {
    const s = stackRef.current;
    if (leavingRef.current !== null) return;
    if (s.length < 2) return setStack([layer({ name: "feed" }, "fade")]);
    const top = s[s.length - 1];
    const slide = dragRef.current !== null || top.anim !== "zoom" || !top.from;
    let to: Rect | undefined;
    if (!slide) {
      // Shrink back into the card where it is now; fall back to where it was.
      const id = (top.route as { design?: { id: string } }).design?.id;
      const el = id ? document.querySelectorAll(`[data-layer="${s[s.length - 2].id}"] [data-tile="${id}"]`)[0] : null;
      const r = el?.getBoundingClientRect();
      to = r && r.bottom > 0 && r.top < window.innerHeight ? { top: r.top, left: r.left, width: r.width, height: r.height } : top.from;
    }
    setLeaving({ id: top.id, to, slide });
    setTimeout(() => {
      setStack((cur) => cur.filter((e) => e.id !== top.id));
      setLeaving(null);
      setDrag(null);
      setPull(null);
    }, slide ? DURATION : CLOSE_MS);
  }, []);

  // Stable, so the memoised screens below don't re-render while a layer moves.
  const nav: Nav = useMemo(
    () => ({
      go: (r, from) => setStack((s) => [...s, from ? layer(r, "zoom", from) : layer(r, "push")]),
      present: (r) => setStack((s) => [...s, layer(r, "modal")]),
      replace: (r) => setStack((s) => [...s.slice(0, -1), layer(r, "fade")]),
      back,
      root: (r) => setStack([layer(r, "none")]),
    }),
    [back],
  );

  useEffect(() => {
    const b = tg?.BackButton;
    if (!b) return;
    if (stack.length > 1) b.show();
    else b.hide();
    b.onClick(back);
    return () => b.offClick(back);
  }, [stack.length, back]);

  // Two gestures on the top layer: swipe from the left edge to go back (pushed
  // screens), or pull down from the top of the page to close (zoomed and modal screens).
  type Gesture = { x: number; y: number; t: number; mode: "edge" | "pull" | null; canEdge: boolean; canPull: boolean; scroller: HTMLElement | null };
  const start = useRef<Gesture | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    if (stack.length < 2 || leaving !== null) return;
    const top = stack[stack.length - 1];
    const p = e.touches[0];
    const scroller = (e.currentTarget as HTMLElement).querySelector<HTMLElement>(".scroller");
    const canEdge = top.anim !== "modal" && p.clientX <= EDGE;
    const canPull = (top.anim === "zoom" || top.anim === "modal") && (scroller?.scrollTop ?? 0) <= 0;
    // Leave text fields alone: dragging in them selects text.
    if ((e.target as HTMLElement).closest("input, textarea, [contenteditable]")) return;
    if (!canEdge && !canPull) return;
    start.current = { x: p.clientX, y: p.clientY, t: Date.now(), mode: null, canEdge, canPull, scroller };
  };
  const onTouchMove = (e: React.TouchEvent) => {
    const s = start.current;
    if (!s) return;
    const p = e.touches[0];
    const dx = p.clientX - s.x;
    const dy = p.clientY - s.y;
    if (!s.mode) {
      if (s.canEdge && dx > 8 && dx > Math.abs(dy)) s.mode = "edge";
      else if (s.canPull && dy > 8 && dy > Math.abs(dx) && (s.scroller?.scrollTop ?? 0) <= 0) {
        s.mode = "pull";
        if (s.scroller) s.scroller.style.overflowY = "hidden"; // stop the page scrolling under the finger
      } else if (Math.abs(dx) > 12 || Math.abs(dy) > 12) return void (start.current = null);
      else return;
    }
    if (s.mode === "edge") setDrag(Math.max(0, dx));
    else setPull({ dx, dy: Math.max(0, dy) });
  };
  const onTouchEnd = () => {
    const s = start.current;
    start.current = null;
    if (s?.scroller) s.scroller.style.overflowY = "";
    if (!s || !s.mode) return;
    const ms = Math.max(1, Date.now() - s.t);
    if (s.mode === "edge") {
      if (drag === null) return;
      if (drag > window.innerWidth / 3 || drag / ms > 0.6) (haptic(), back());
      else setDrag(null);
    } else {
      if (!pull) return;
      if (pull.dy > 120 || (pull.dy > 30 && pull.dy / ms > 0.5)) (haptic(), back());
      else setPull(null); // springs back
    }
  };

  const top = stack.length - 1;
  const W = window.innerWidth || 390;
  const H = window.innerHeight || 844;
  const isLeavingTop = leaving?.id === stack[top].id;
  const progress = drag !== null ? Math.min(1, drag / W) : leaving?.slide ? 1 : 0;
  const following = drag !== null && leaving === null; // follow the finger without easing
  const ease = `transform ${DURATION}ms cubic-bezier(.2,.8,.2,1)`;
  const zoomT = `transform ${OPEN_MS}ms ${CURVE}, clip-path ${OPEN_MS}ms ${CURVE}`;
  const closeT = `transform ${CLOSE_MS}ms ${CURVE}, clip-path ${CLOSE_MS}ms ${CURVE}`;
  const pullP = pull ? Math.min(1, pull.dy / H) : 0;

  // How dark the page under a zoomed or modal screen is.
  const topL = stack[top];
  const dims = top > 0 && (topL.anim === "zoom" || topL.anim === "modal") && drag === null;
  const scrim = !dims ? 0 : isLeavingTop || (topL.anim === "zoom" && !entered.has(topL.id)) ? 0 : 0.28 * (1 - pullP * 1.6);
  // The card the zoomed screen came out of is hidden while it's open, so it looks like one object.
  const hideTile = topL.anim === "zoom" && (topL.route as { design?: { id: string } }).design?.id;

  return (
    <>
      {hideTile && <style>{`[data-layer="${stack[top - 1]?.id}"] [data-tile="${hideTile}"]{visibility:hidden}`}</style>}
      {stack.map((e, i) => {
        const isTop = i === top;
        const under = i === top - 1;
        const isLeaving = e.id === leaving?.id;
        let style: React.CSSProperties = {};
        let cls = "layer";
        if (isTop) {
          if (e.anim === "zoom" && e.from && drag === null && !leaving?.slide) {
            if (isLeaving) style = { ...overCard(leaving!.to ?? e.from, W, H), transition: closeT };
            else if (pull) {
              // Shrinks a little and follows the finger, with rounded corners.
              const sc = 1 - pullP * 0.45;
              style = {
                // Same origin as the open/close animation, so letting go never jumps.
                transformOrigin: "0 0",
                transform: `translate(${pull.dx * 0.6 + (W * (1 - sc)) / 2}px, ${pull.dy * 0.7}px) scale(${sc})`,
                clipPath: `inset(0px 0px 0px 0px round ${Math.min(RADIUS * 2, pull.dy / 3) / sc}px)`,
                transition: "none",
              };
            } else if (!entered.has(e.id)) style = { ...overCard(e.from, W, H), transition: "none" };
            else style = { ...FULL, transition: zoomT };
            style.willChange = "transform, clip-path";
          } else if (e.anim === "modal" && (isLeaving || pull)) {
            style = isLeaving
              ? { transform: "translateY(100%)", transition: `transform ${CLOSE_MS}ms ${CURVE}` }
              : { transform: `translateY(${pull!.dy}px)`, transition: "none" };
          } else if (e.anim === "modal") {
            cls += " layer-modal";
            style = { transition: `transform ${CLOSE_MS}ms ${CURVE}` };
          } else if (drag !== null || isLeaving) {
            style = { transform: `translateX(${progress * 100}%)`, transition: following ? "none" : ease, boxShadow: "-20px 0 40px rgba(0,0,0,.08)" };
          } else cls += ` layer-${e.anim}`;
        } else if (under) {
          const topIsOver = stack[top].anim === "modal" || (stack[top].anim === "zoom" && drag === null && !leaving?.slide);
          const moving = drag !== null || !!leaving?.slide;
          if (topIsOver) style = {};
          else if (moving) style = { transform: `translateX(${-30 + progress * 30}%)`, transition: following ? "none" : ease };
          else if (stack[top].anim === "push") cls += " layer-under";
          else style = { visibility: "hidden" };
        } else style = { visibility: "hidden" };
        return (
          <React.Fragment key={e.id}>
            {isTop && top > 0 && (
              <div
                className="layer-scrim"
                aria-hidden="true"
                style={{ zIndex: i * 2, opacity: scrim, transition: pull ? "none" : `opacity ${isLeavingTop ? CLOSE_MS : OPEN_MS}ms ${CURVE}` }}
              />
            )}
            <div
              data-layer={e.id}
              className={cls}
              style={{ ...style, zIndex: i * 2 + 1 }}
              aria-hidden={!isTop}
              onTouchStart={isTop ? onTouchStart : undefined}
              onTouchMove={isTop ? onTouchMove : undefined}
              onTouchEnd={isTop ? onTouchEnd : undefined}
              onTouchCancel={isTop ? onTouchEnd : undefined}
            >
              <Screen route={e.route} nav={nav} />
            </div>
          </React.Fragment>
        );
      })}
      <Toaster />
      {onboard && <Onboarding onDone={() => setOnboard(false)} />}
      {splash !== "off" && (
        <div className={`splash ${splash === "out" ? "out" : ""}`} role="status" aria-label={t("Opening Forma")}>
          <div className="word" aria-hidden="true">
            {"forma".split("").map((ch, i) => <span key={i} style={{ animationDelay: `${i * 70}ms` }}>{ch}</span>)}
          </div>
        </div>
      )}
    </>
  );
}

// A screen only re-renders when its own route changes, never on every frame of a
// swipe, pull or zoom (those only move the layer around it).
const Screen = memo(function Screen({ route, nav }: { route: Route; nav: Nav }) {
  return <div className="scroller">{screen(route, nav)}</div>;
});

function screen(route: Route, nav: Nav) {
  switch (route.name) {
    case "feed": return <Feed nav={nav} />;
    case "create": return <Create nav={nav} prompt={route.prompt} product={route.product} />;
    case "generating": return <Generating key={route.prompt} nav={nav} prompt={route.prompt} product={route.product} prefs={route.prefs} />;
    case "takes": return <Takes nav={nav} design={route.design} />;
    case "make": return <Make nav={nav} design={route.design} variant={route.variant} />;
    case "order": return <OrderView nav={nav} id={route.id} />;
    case "mine": return <Mine nav={nav} tab={route.tab} />;
    case "detail": return <Detail nav={nav} design={route.design} />;
    case "search": return <Search nav={nav} />;
    case "plan": return <Plan nav={nav} />;
    case "place": return <Placer nav={nav} design={route.design} variant={route.variant} />;
    case "delivery": return <Delivery nav={nav} design={route.design} variant={route.variant} draft={route.draft} />;
    case "review": return <Review nav={nav} design={route.design} variant={route.variant} draft={route.draft} />;
    case "view3d": return <View3D nav={nav} design={route.design} variant={route.variant} />;
  }
}
