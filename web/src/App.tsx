import React, { useCallback, useEffect, useRef, useState } from "react";
import { tg, haptic } from "./tg";
import { Toaster } from "./overlay";
import { Feed, Create, Generating, Takes, Make, OrderView, Mine, Detail, Search, View3D, type Route, type Nav } from "./screens";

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

export default function App() {
  const [stack, setStack] = useState<Layer[]>(() => [layer(initialRoute(), "none")]);
  const [leaving, setLeaving] = useState<number | null>(null);
  const [drag, setDrag] = useState<number | null>(null); // back-swipe distance in px
  const stackRef = useRef(stack);
  stackRef.current = stack;
  const leavingRef = useRef(leaving);
  leavingRef.current = leaving;

  const [splash, setSplash] = useState<"on" | "out" | "off">("on");
  useEffect(() => {
    const a = setTimeout(() => setSplash("out"), 1400);
    const b = setTimeout(() => setSplash("off"), 1800);
    return () => (clearTimeout(a), clearTimeout(b));
  }, []);

  const back = useCallback(() => {
    const s = stackRef.current;
    if (leavingRef.current !== null) return;
    if (s.length < 2) return setStack([layer({ name: "feed" }, "fade")]);
    const top = s[s.length - 1];
    setLeaving(top.id);
    setTimeout(() => {
      setStack((cur) => cur.filter((e) => e.id !== top.id));
      setLeaving(null);
      setDrag(null);
    }, DURATION);
  }, []);

  const nav: Nav = {
    go: (r, from) => setStack((s) => [...s, from ? layer(r, "zoom", from) : layer(r, "push")]),
    present: (r) => setStack((s) => [...s, layer(r, "modal")]),
    replace: (r) => setStack((s) => [...s.slice(0, -1), layer(r, "fade")]),
    back,
    root: (r) => setStack([layer(r, "none")]),
  };

  useEffect(() => {
    const b = tg?.BackButton;
    if (!b) return;
    if (stack.length > 1) b.show();
    else b.hide();
    b.onClick(back);
    return () => b.offClick(back);
  }, [stack.length, back]);

  // Swipe from the left edge to go back.
  const start = useRef<{ x: number; y: number; t: number; locked: boolean } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    if (stack.length < 2 || leaving !== null || stack[stack.length - 1].anim === "modal") return;
    const p = e.touches[0];
    if (p.clientX > EDGE) return;
    start.current = { x: p.clientX, y: p.clientY, t: Date.now(), locked: false };
  };
  const onTouchMove = (e: React.TouchEvent) => {
    const s = start.current;
    if (!s) return;
    const p = e.touches[0];
    const dx = p.clientX - s.x;
    const dy = Math.abs(p.clientY - s.y);
    if (!s.locked) {
      if (dy > 12 && dy > dx) return void (start.current = null); // vertical scroll wins
      if (dx > 8) s.locked = true;
      else return;
    }
    setDrag(Math.max(0, dx));
  };
  const onTouchEnd = () => {
    const s = start.current;
    start.current = null;
    if (!s || drag === null) return setDrag(null);
    const speed = drag / Math.max(1, Date.now() - s.t);
    if (drag > window.innerWidth / 3 || speed > 0.6) {
      haptic();
      back();
    } else setDrag(null);
  };

  const top = stack.length - 1;
  const width = window.innerWidth || 390;
  const progress = drag !== null ? Math.min(1, drag / width) : leaving !== null ? 1 : 0;
  const following = drag !== null && leaving === null; // follow the finger without easing
  const ease = `transform ${DURATION}ms cubic-bezier(.2,.8,.2,1)`;

  return (
    <>
      {stack.map((e, i) => {
        const isTop = i === top;
        const under = i === top - 1;
        const isLeaving = e.id === leaving;
        let style: React.CSSProperties = {};
        let cls = "layer";
        if (isTop) {
          if (e.anim === "zoom" && e.from && drag === null) {
            const f = e.from;
            const clip = `inset(${f.top}px ${window.innerWidth - f.left - f.width}px ${window.innerHeight - f.top - f.height}px ${f.left}px round 22px)`;
            style = isLeaving
              ? { clipPath: clip, transition: `clip-path ${DURATION}ms cubic-bezier(.4,0,.2,1)` }
              : { ["--from" as string]: clip } as React.CSSProperties;
            if (!isLeaving) cls += " layer-zoom";
          } else if (isLeaving && e.anim === "modal") {
            style = { transform: "translateY(100%)", transition: ease };
          } else if (drag !== null || isLeaving) {
            style = { transform: `translateX(${progress * 100}%)`, transition: following ? "none" : ease, boxShadow: "-20px 0 40px rgba(0,0,0,.08)" };
          } else cls += ` layer-${e.anim}`;
        } else if (under) {
          const topIsModal = stack[top].anim === "modal" || (stack[top].anim === "zoom" && drag === null);
          const moving = drag !== null || leaving !== null;
          if (topIsModal) style = {};
          else if (moving) style = { transform: `translateX(${-30 + progress * 30}%)`, transition: following ? "none" : ease };
          else if (stack[top].anim === "push") cls += " layer-under";
          else style = { visibility: "hidden" };
        } else style = { visibility: "hidden" };
        return (
          <div
            key={e.id}
            className={cls}
            style={{ ...style, zIndex: i + 1 }}
            aria-hidden={!isTop}
            onTouchStart={isTop ? onTouchStart : undefined}
            onTouchMove={isTop ? onTouchMove : undefined}
            onTouchEnd={isTop ? onTouchEnd : undefined}
          >
            <div className="scroller">{screen(e.route, nav)}</div>
          </div>
        );
      })}
      <Toaster />
      {splash !== "off" && (
        <div className={`splash ${splash === "out" ? "out" : ""}`} role="status" aria-label="Opening Forma">
          <div className="word" aria-hidden="true">
            {"forma".split("").map((ch, i) => <span key={i} style={{ animationDelay: `${i * 70}ms` }}>{ch}</span>)}
          </div>
        </div>
      )}
    </>
  );
}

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
    case "view3d": return <View3D nav={nav} design={route.design} variant={route.variant} />;
  }
}
