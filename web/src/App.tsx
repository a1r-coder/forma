import { useCallback, useEffect, useState } from "react";
import { tg } from "./tg";
import { Feed, Create, Generating, Takes, Make, OrderView, Mine, Detail, type Route, type Nav } from "./screens";

function initialRoute(): Route {
  const q = new URLSearchParams(location.search);
  const order = q.get("order") ?? (tg?.initDataUnsafe?.start_param?.startsWith("order_") ? tg.initDataUnsafe.start_param.slice(6) : null);
  return order ? { name: "order", id: order } : { name: "feed" };
}

export default function App() {
  const [stack, setStack] = useState<Route[]>(() => [initialRoute()]);
  const [dir, setDir] = useState<"push" | "back" | "fade">("fade");
  const [n, setN] = useState(0); // changes on every navigation so the page animates
  const route = stack[stack.length - 1];
  const [splash, setSplash] = useState<"on" | "out" | "off">("on");
  useEffect(() => {
    const a = setTimeout(() => setSplash("out"), 1400);
    const b = setTimeout(() => setSplash("off"), 1800);
    return () => (clearTimeout(a), clearTimeout(b));
  }, []);
  const move = (d: "push" | "back" | "fade", f: (s: Route[]) => Route[]) => {
    setDir(d);
    setN((x) => x + 1);
    setStack(f);
  };

  const nav: Nav = {
    go: (r) => move("push", (s) => [...s, r]),
    replace: (r) => move("fade", (s) => [...s.slice(0, -1), r]),
    back: () => move("back", (s) => (s.length > 1 ? s.slice(0, -1) : [{ name: "feed" }])),
    root: (r) => move("fade", () => [r]),
  };

  const onBack = useCallback(() => {
    setDir("back");
    setN((x) => x + 1);
    setStack((s) => (s.length > 1 ? s.slice(0, -1) : s));
  }, []);
  useEffect(() => {
    const b = tg?.BackButton;
    if (!b) return;
    if (stack.length > 1) b.show();
    else b.hide();
    b.onClick(onBack);
    return () => b.offClick(onBack);
  }, [stack.length, onBack]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route]);

  return (
    <>
      <div key={n} className={`page-${dir}`} style={{ minHeight: "100%" }}>
        {screen(route, nav)}
      </div>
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
    case "generating": return <Generating key={route.prompt} nav={nav} prompt={route.prompt} product={route.product} />;
    case "takes": return <Takes nav={nav} design={route.design} />;
    case "make": return <Make nav={nav} design={route.design} variant={route.variant} />;
    case "order": return <OrderView nav={nav} id={route.id} />;
    case "mine": return <Mine nav={nav} tab={route.tab} />;
    case "detail": return <Detail nav={nav} design={route.design} />;
  }
}
