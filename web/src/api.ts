import { tg } from "./tg";
import { t, lang } from "./i18n";
import type { Design, Order } from "../../shared/types";

export type OrderWithDesign = Order & { design: Design | null };


async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: { "content-type": "application/json", "x-telegram-init-data": tg?.initData ?? "", "x-forma-lang": lang, ...(init?.headers ?? {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(t(body.error ?? "Something went wrong. Please try again."));
  return body as T;
}

export const api = {
  hello: () => call<{ ok: boolean }>("/hello", { method: "POST" }),
  me: () => call<{ user: { first_name?: string }; prices: { tee: number; hoodie: number }; demoPayments: boolean }>("/me"),
  publicConfig: () => call<{ prices: { tee: number; hoodie: number }; bot: string }>("/public/config"),
  feed: () => call<{ basics: Design[]; designs: Design[] }>("/feed"),
  search: (q: string) => call<Design[]>(`/search?q=${encodeURIComponent(q)}`),
  myDesigns: () => call<Design[]>("/designs/mine"),
  design: (id: string) => call<Design>(`/designs/${id}`),
  createDesign: (prompt: string, product: "tee" | "hoodie", prefs?: { color?: string; placement?: string }) =>
    call<Design>("/designs", { method: "POST", body: JSON.stringify({ prompt, product, ...prefs }) }),
  createOrder: (b: { designId: string; variant: string; size: string; qty: number; phone: string; address: string }) =>
    call<{ order: Order; invoiceLink: string | null }>("/orders", { method: "POST", body: JSON.stringify(b) }),
  demoPay: (id: string) => call<Order>(`/orders/${id}/demo-pay`, { method: "POST" }),
  orders: () => call<OrderWithDesign[]>("/orders"),
  order: (id: string) => call<OrderWithDesign>(`/orders/${id}`),
};

export const fmt = (n: number) => n.toLocaleString("ru-RU").replace(/\u00a0/g, " ");
