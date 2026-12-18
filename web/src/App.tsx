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
  const route = stack[stack.length - 1];

  const nav: Nav = {
    go: (r) => setStack((s) => [...s, r]),
    replace: (r) => setStack((s) => [...s.slice(0, -1), r]),
    back: () => setStack((s) => (s.length > 1 ? s.slice(0, -1) : [{ name: "feed" }])),
    root: (r) => setStack([r]),
  };

  const onBack = useCallback(() => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)), []);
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
