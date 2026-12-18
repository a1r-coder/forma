import React, { useEffect, useState } from "react";
import { api, fmt, type AdminStats } from "./api";
import { Icon } from "./ui";
import type { Nav } from "./screens";

// Owner-only statistics. The server checks the Telegram id against ADMIN_IDS;
// this screen only shows what /api/admin/stats returns.
const STATUS_LABEL: Record<string, string> = {
  awaiting_payment: "Awaiting payment",
  paid: "Paid",
  sent: "At print shop",
  printing: "Printing",
  delivering: "Out for delivery",
  delivered: "Delivered",
  cancelled: "Cancelled",
};
const LANG_LABEL: Record<string, string> = { en: "English", ru: "Русский", uz: "O'zbekcha", "?": "Unknown" };

const ago = (t?: number) => {
  if (!t) return "—";
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
};

function Tile({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="card col" style={{ gap: 2, padding: "14px 16px" }}>
      <span className="small muted">{label}</span>
      <span style={{ fontSize: 26, fontWeight: 700, letterSpacing: -0.8, fontVariantNumeric: "tabular-nums" }}>{value}</span>
      {sub && <span className="small muted">{sub}</span>}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="col" style={{ gap: 10, marginTop: 22 }}>
      <h2 className="label" style={{ margin: "0 4px" }}>{title}</h2>
      {children}
    </section>
  );
}

// Last 14 days: designs and paid orders side by side per day.
function Daily({ days }: { days: AdminStats["daily"] }) {
  const max = Math.max(1, ...days.flatMap((d) => [d.designs, d.orders, d.users]));
  const [focus, setFocus] = useState(days.length - 1);
  const f = days[focus];
  return (
    <div className="card col" style={{ gap: 12, padding: 16 }}>
      <div className="row between small">
        <span style={{ fontWeight: 600 }}>{new Date(`${f.day}T12:00:00`).toLocaleDateString([], { day: "numeric", month: "short" })}</span>
        <span className="muted" style={{ fontVariantNumeric: "tabular-nums" }}>{f.users} new · {f.designs} designs · {f.orders} paid · {fmt(f.revenue)} so'm</span>
      </div>
      <div className="row" role="img" aria-label="New users, designs and paid orders per day, last 14 days" style={{ alignItems: "flex-end", gap: 4, height: 120 }}>
        {days.map((d, i) => (
          <button key={d.day} onClick={() => setFocus(i)} aria-label={`${d.day}: ${d.users} new users, ${d.designs} designs, ${d.orders} paid orders`}
            style={{ flex: 1, height: "100%", display: "flex", alignItems: "flex-end", justifyContent: "center", gap: 1, border: "none", padding: 0, cursor: "pointer", borderRadius: 6, background: i === focus ? "var(--soft)" : "transparent" }}>
            {[["users", "#9aa0a6"], ["designs", "var(--blue)"], ["orders", "var(--ink)"]].map(([k, c]) => (
              <span key={k} style={{ width: "30%", height: `${(d[k as "users"] / max) * 100}%`, minHeight: d[k as "users"] ? 3 : 0, background: c, borderRadius: 2 }} />
            ))}
          </button>
        ))}
      </div>
      <div className="row small muted" style={{ gap: 14 }}>
        {[["New users", "#9aa0a6"], ["Designs", "var(--blue)"], ["Paid orders", "var(--ink)"]].map(([l, c]) => (
          <span key={l} className="row" style={{ gap: 6 }}><span style={{ width: 10, height: 10, borderRadius: 3, background: c }} />{l}</span>
        ))}
      </div>
    </div>
  );
}

function Bars({ rows }: { rows: [string, number][] }) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  if (!rows.length) return <div className="card small muted" style={{ padding: 16 }}>Nothing yet.</div>;
  return (
    <div className="card col" style={{ gap: 10, padding: 16 }}>
      {rows.map(([label, n]) => (
        <div key={label} className="col" style={{ gap: 4 }}>
          <div className="row between small"><span>{label}</span><span style={{ fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{n}</span></div>
          <div style={{ height: 6, borderRadius: 999, background: "var(--line)", overflow: "hidden" }}>
            <div style={{ width: `${(n / max) * 100}%`, height: "100%", background: "var(--blue)", borderRadius: 999 }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function List({ rows }: { rows: { key: string; title: string; meta: string; right?: string }[] }) {
  if (!rows.length) return <div className="card small muted" style={{ padding: 16 }}>Nothing yet.</div>;
  return (
    <div className="card col" style={{ padding: "4px 16px" }}>
      {rows.map((r, i) => (
        <div key={r.key} className="row between" style={{ gap: 12, padding: "12px 0", borderTop: i ? "1px solid var(--line)" : "none" }}>
          <div className="col" style={{ minWidth: 0, gap: 2 }}>
            <span style={{ fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.title}</span>
            <span className="small muted" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.meta}</span>
          </div>
          {r.right && <span className="small" style={{ fontWeight: 600, whiteSpace: "nowrap" }}>{r.right}</span>}
        </div>
      ))}
    </div>
  );
}

export function Admin({ nav }: { nav: Nav }) {
  const [data, setData] = useState<AdminStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api.adminStats().then((d) => (setData(d), setError(null))).catch((e) => setError(e.message));
  useEffect(() => {
    load();
    const t = setInterval(load, 15000); // live-ish while open
    return () => clearInterval(t);
  }, []);

  return (
    <div className="screen">
      <div className="row between">
        <button className="circle" aria-label="Back" onClick={nav.back}><Icon name="back" size={20} stroke={2} /></button>
        <span className="title">Statistics</span>
        <button className="circle" aria-label="Refresh" onClick={load}><Icon name="remix" size={20} /></button>
      </div>
      {error && <div className="error" style={{ marginTop: 16 }}>{error}</div>}
      {!data && !error && <div className="col" style={{ gap: 10, marginTop: 16 }}>{[0, 1, 2].map((i) => <div key={i} className="shimmer" style={{ height: 90, borderRadius: 22 }} />)}</div>}
      {data && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 16 }}>
            <Tile label="Users" value={data.totals.users} sub={`+${data.totals.newUsers7d} this week`} />
            <Tile label="Active today" value={data.totals.active24h} sub={`${data.totals.active7d} this week`} />
            <Tile label="Designs" value={data.totals.designs} sub={`${data.totals.designs24h} today`} />
            <Tile label="Paid orders" value={data.totals.paidOrders} sub={`${data.totals.orders} started`} />
            <Tile label="Revenue, so'm" value={fmt(data.totals.revenue)} sub={data.totals.avgOrder ? `avg ${fmt(data.totals.avgOrder)}` : undefined} />
            <Tile label="App opens" value={data.totals.opens} />
          </div>

          <Section title="Last 14 days"><Daily days={data.daily} /></Section>

          <Section title="Funnel">
            <Bars rows={[["Opened the app", data.funnel.users], ["Made a design", data.funnel.designers], ["Paid for an order", data.funnel.buyers]]} />
          </Section>

          <Section title="Orders by status">
            <Bars rows={Object.entries(data.byStatus).map(([k, n]) => [STATUS_LABEL[k] ?? k, n] as [string, number])} />
          </Section>

          <Section title="Languages">
            <Bars rows={Object.entries(data.langs).sort((a, b) => b[1] - a[1]).map(([k, n]) => [LANG_LABEL[k] ?? k, n] as [string, number])} />
          </Section>

          <Section title="Newest users">
            <List rows={data.recentUsers.map((u) => ({ key: String(u.id), title: u.username ? `${u.name} · @${u.username}` : u.name, meta: `joined ${ago(u.firstSeen)} · seen ${ago(u.lastSeen)} · ${LANG_LABEL[(u.lang ?? "?").slice(0, 2)] ?? u.lang}`, right: `${u.opens} opens` }))} />
          </Section>

          <Section title="Latest designs">
            <List rows={data.recentDesigns.map((d) => ({ key: d.id, title: d.prompt, meta: `${d.product === "hoodie" ? "Hoodie" : "T-shirt"} · ${d.by} · ${ago(d.createdAt)}` }))} />
          </Section>

          <Section title="Latest orders">
            <List rows={data.recentOrders.map((o) => ({ key: o.id, title: `${o.id} · ${o.product === "hoodie" ? "Hoodie" : "T-shirt"} ${o.size} × ${o.qty}`, meta: `${STATUS_LABEL[o.status] ?? o.status} · ${o.by} · ${ago(o.createdAt)}`, right: `${fmt(o.amount)} so'm` }))} />
          </Section>
        </>
      )}
    </div>
  );
}
