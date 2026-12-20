import { tg } from "./tg";
import { t, lang } from "./i18n";
import type { Allowance, Chat, Design, Order, PlanInfo, PlanPurchase, PrintSpot } from "../../shared/types";

export type ChatWithDesigns = Omit<Chat, "items"> & { items: ({ role: "user"; text: string; at: number } | { role: "ai"; designId: string; at: number; design: Design | null })[] };
export type OrderDraft = {
  designId: string; variant: string; size: string; qty: number; phone: string; address: string; prints?: PrintSpot[];
  addressNote?: string; location?: { lat: number; lng: number }; deliveryDate?: string; deliveryWindow?: string;
};

export type OrderWithDesign = Order & { design: Design | null };

// An API error. code "limit" means no designs are left (show Forma Plus).
export class ApiError extends Error {
  constructor(message: string, public code?: string) {
    super(message);
  }
}


async function call<T>(path: string, init?: RequestInit): Promise<T> {
  init?.signal?.throwIfAborted();
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: { "content-type": "application/json", "x-telegram-init-data": tg?.initData ?? "", "x-forma-lang": lang, ...(init?.headers ?? {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(t(body.error ?? "Something went wrong. Please try again."), body.code);
  return body as T;
}

export type Question = { ask: boolean; question: string; options: { label: string; detail: string }[] };

export const api = {
  hello: () => call<{ ok: boolean }>("/hello", { method: "POST" }),
  me: () => call<{ user: { first_name?: string }; prices: { tee: number; hoodie: number }; plan: PlanInfo; allowance: Allowance; demoPayments: boolean; improve?: boolean }>("/me"),
  publicConfig: () => call<{ prices: { tee: number; hoodie: number }; plan: PlanInfo; bot: string }>("/public/config"),
  buyPlan: () => call<{ purchase: PlanPurchase; invoiceLink: string | null }>("/plan", { method: "POST" }),
  planPurchase: (id: string) => call<{ purchase: PlanPurchase; allowance: Allowance }>(`/plan/${id}`),
  demoPayPlan: (id: string) => call<{ purchase: PlanPurchase; allowance: Allowance }>(`/plan/${id}/demo-pay`, { method: "POST" }),
  feed: () => call<{ basics: Design[]; community?: Design[]; designs: Design[] }>("/feed"),
  publish: (id: string, on: boolean) => call<Design>(`/designs/${encodeURIComponent(id)}/publish`, { method: "PUT", body: JSON.stringify({ on }) }),
  search: (q: string) => call<Design[]>(`/search?q=${encodeURIComponent(q)}`),
  myDesigns: () => call<Design[]>("/designs/mine"),
  design: (id: string) => call<Design>(`/designs/${id}`),
  // runId lets Stop find this design on the server; signal cancels the request here.
  stopDesign: (runId: string) => call<{ ok: boolean }>("/designs/stop", { method: "POST", body: JSON.stringify({ runId }) }),
  improvePrompt: (prompt: string, product: "tee" | "hoodie", style?: string) =>
    call<{ prompt: string }>("/prompt/improve", { method: "POST", body: JSON.stringify({ prompt, product, style }) }),
  createDesignRun: (prompt: string, product: "tee" | "hoodie", prefs: { color?: string; placement?: string; style?: string; direction?: string } | undefined, runId: string, signal: AbortSignal) =>
    call<Design>("/designs", { method: "POST", body: JSON.stringify({ prompt, product, ...prefs }), headers: { "x-run-id": runId }, signal }),
  // How a design run ended, after the connection dropped while it was being made.
  designRun: (runId: string) => call<{ status: "done"; design: Design } | { status: "error"; error: string; code?: string } | { status: "working" | "unknown" }>(`/designs/run/${encodeURIComponent(runId)}`),
  createDesign: (prompt: string, product: "tee" | "hoodie", prefs?: { color?: string; placement?: string }) =>
    call<Design>("/designs", { method: "POST", body: JSON.stringify({ prompt, product, ...prefs }) }),
  // The person's own picture becomes a design (free; no AI is used).
  uploadDesign: (file: File, product: "tee" | "hoodie", color?: string) =>
    call<Design>(`/designs/upload?product=${product}${color ? `&color=${encodeURIComponent(color)}` : ""}`, { method: "POST", body: file, headers: { "content-type": file.type } }),
  // The designer's question before painting (free): three answers to tap, or none.
  askQuestion: (prompt: string, product: "tee" | "hoodie", color?: string, answers: { q: string; a: string }[] = []) =>
    call<Question>("/designs/ask", { method: "POST", body: JSON.stringify({ prompt, product, ...(color ? { color } : {}), answers }) }),
  saved: () => call<Design[]>("/saved"),
  setSaved: (id: string, on: boolean) => call<{ ids: string[] }>(`/saved/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify({ on }) }),
  chats: () => call<ChatWithDesigns[]>("/chats"),
  addChat: (chatId: string | null, items: ({ role: "user"; text: string } | { role: "ai"; designId: string })[]) =>
    call<{ id: string; title: string }>("/chats", { method: "POST", body: JSON.stringify({ chatId, items }) }),
  deleteChat: (id: string) => call<{ ok: boolean }>(`/chats/${encodeURIComponent(id)}`, { method: "DELETE" }),
  createOrder: (b: OrderDraft) =>
    call<{ order: Order; invoiceLink: string | null }>("/orders", { method: "POST", body: JSON.stringify(b) }),
  demoPay: (id: string) => call<Order>(`/orders/${id}/demo-pay`, { method: "POST" }),
  orders: () => call<OrderWithDesign[]>("/orders"),
  order: (id: string) => call<OrderWithDesign>(`/orders/${id}`),
};

export const fmt = (n: number) => n.toLocaleString("ru-RU").replace(/\u00a0/g, " ");
