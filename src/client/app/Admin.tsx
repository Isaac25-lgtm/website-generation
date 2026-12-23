import { useState } from "react";
import { Navigate } from "react-router";
import { api, fmtDate, money, useApp, useAsync, usd } from "../lib";
import { LoadingPage, Spinner } from "../components/ui";
import AdminStep from "./AdminStep";

const TABS = ["overview", "projects", "users", "tickets", "payments", "services", "orders", "settings", "audit"] as const;

export default function Admin() {
  const { me } = useApp();
  const [tab, setTab] = useState<(typeof TABS)[number]>("overview");
  if (!me?.isAdmin) return <Navigate to="/dashboard" replace />;
  if (!me.adminUnlocked) return <AdminStep />;
  return (
    <div className="container app-main" style={{ width: "min(100% - 2rem, 1400px)" }}>
      <div className="page-title"><h1>Admin</h1><span className="badge red">Restricted · all actions are audited</span></div>
      <div className="tabs" role="tablist">{TABS.map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{t[0].toUpperCase() + t.slice(1)}</button>)}</div>
      {tab === "overview" && <Overview />}
      {tab === "projects" && <Projects />}
      {tab === "users" && <Users />}
      {tab === "tickets" && <Tickets />}
      {tab === "payments" && <Payments />}
      {tab === "services" && <Services />}
      {tab === "orders" && <Orders />}
      {tab === "settings" && <Settings />}
      {tab === "audit" && <Audit />}
    </div>
  );
}

function Overview() {
  const { data } = useAsync(() => api("/api/admin/overview"), []);
  if (!data) return <LoadingPage />;
  const stat = (l: string, v: React.ReactNode) => <div className="card"><span className="muted small">{l}</span><div style={{ font: "700 1.8rem var(--font-h)" }}>{v}</div></div>;
  const gen = data.generation.reduce((a: any, g: any) => ({ n: a.n + g.n, tin: a.tin + g.tin, tout: a.tout + g.tout }), { n: 0, tin: 0, tout: 0 });
  return (
    <div className="stack">
      <div className="grid-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
        {stat("Users", `${data.users} (${data.usersLast30} in 30d)`)}
        {stat("Live customer sites", data.liveSites)}
        {stat("Real store orders", data.realOrders)}
        {stat("Generation jobs (30d)", `${gen.n} · ${gen.tin + gen.tout} tokens`)}
        {stat(`AI spending, ${data.aiSpend.month}`, `$${data.aiSpend.usd.toFixed(2)} of $${data.aiSpend.limitUsd}`)}
        {stat("Media stored", data.media.map((m: any) => `${(m.b / 1048576).toFixed(1)} MB in ${m.storage}`).join(", ") || "0")}
        {stat("Failed inspirations (30d)", data.failedInspirations30)}
      </div>
      <div className="grid-2">
        <div className="card"><h3>Projects by type/status</h3><table className="table"><tbody>{data.projects.map((p: any, i: number) => <tr key={i}><td>{p.site_type}</td><td>{p.status}</td><td>{p.n}</td></tr>)}</tbody></table></div>
        <div className="card"><h3>Payments</h3>{data.payments.length ? <table className="table"><tbody>{data.payments.map((p: any, i: number) => <tr key={i}><td>{p.mode}</td><td>{p.status}</td><td>{p.n}</td><td>{usd(p.cents)}</td></tr>)}</tbody></table> : <p className="muted small">No payments recorded.</p>}
          <h3 style={{ marginTop: "1rem" }}>Webhooks</h3>{data.webhooks.length ? data.webhooks.map((w: any) => <span key={w.status} className="badge" style={{ marginRight: 4 }}>{w.status}: {w.n}</span>) : <p className="muted small">None received.</p>}</div>
        <div className="card"><h3>Support tickets</h3>{data.tickets.map((t: any) => <span key={t.status} className="badge" style={{ marginRight: 4 }}>{t.status}: {t.n}</span>)}</div>
        <div className="card"><h3>Recent errors</h3>{data.recentErrors.length ? <ul className="small">{data.recentErrors.map((e: any) => <li key={e.id}>{fmtDate(e.created_at)} {e.route}: {e.message}</li>)}</ul> : <p className="muted small">No errors logged.</p>}</div>
      </div>
    </div>
  );
}

function Projects() {
  const { toast, ask } = useApp();
  const [q, setQ] = useState("");
  const { data, reload } = useAsync(() => api(`/api/admin/projects?q=${encodeURIComponent(q)}`), [q]);
  const grant = async (id: string) => { const reason = await ask({ title: "Grant demo access", message: "This lets the owner publish without paying. Use it for demos and testing only.", input: { label: "Reason (recorded in the audit log)", required: true }, confirmLabel: "Grant access" }); if (!reason) return; try { await api(`/api/admin/projects/${id}/entitlement`, { body: { reason } }); toast("Demo entitlement granted"); reload(); } catch (e) { toast((e as Error).message, "err"); } };
  const suspend = async (id: string, s: boolean) => { const reason = await ask({ title: s ? "Suspend this site" : "Reinstate this site", message: s ? "The site goes offline for visitors until it is reinstated." : "The site becomes available to visitors again.", input: { label: "Reason (recorded in the audit log)", required: true }, confirmLabel: s ? "Suspend" : "Reinstate", danger: s }); if (!reason) return; try { await api(`/api/admin/projects/${id}/suspend`, { body: { reason, suspend: s } }); toast("Done"); reload(); } catch (e) { toast((e as Error).message, "err"); } };
  return (
    <div className="stack">
      <input className="input" style={{ maxWidth: 320 }} placeholder="Search name, address or owner email" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search projects" />
      {!data ? <Spinner /> : <div className="table-wrap"><table className="table"><thead><tr><th>Project</th><th>Owner</th><th>Type</th><th>Status</th><th>Entitlement</th><th></th></tr></thead><tbody>
        {data.projects.map((p: any) => <tr key={p.id}><td><b>{p.name}</b>{p.is_demo ? <span className="badge amber" style={{ marginLeft: 4 }}>demo</span> : null}<div className="tiny muted">/s/{p.slug}/</div></td><td className="small">{p.owner}</td><td>{p.site_type}</td><td>{p.status}{p.pub_status ? ` · ${p.pub_status}` : ""}</td><td>{p.entitlement || "—"}</td>
          <td className="row" style={{ gap: 4 }}>{!p.entitlement && <button className="btn btn-sm" onClick={() => grant(p.id)}>Grant demo</button>}{p.entitlement === "admin_demo" && !p.is_demo && <button className="btn btn-sm" onClick={async () => { await api(`/api/admin/projects/${p.id}/entitlement`, { method: "DELETE" }); reload(); }}>Revoke demo</button>}{p.status === "suspended" ? <button className="btn btn-sm" onClick={() => suspend(p.id, false)}>Reinstate</button> : <button className="btn btn-sm btn-danger" onClick={() => suspend(p.id, true)}>Suspend</button>}{p.pub_status === "live" && <a className="btn btn-sm" href={`/s/${p.slug}/`} target="_blank" rel="noreferrer">View</a>}</td></tr>)}
      </tbody></table></div>}
    </div>
  );
}

function Users() {
  const { toast, ask } = useApp();
  const [q, setQ] = useState("");
  const { data, reload } = useAsync(() => api(`/api/admin/users?q=${encodeURIComponent(q)}`), [q]);
  return (
    <div className="stack">
      <input className="input" style={{ maxWidth: 320 }} placeholder="Search users" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search users" />
      {!data ? <Spinner /> : <div className="table-wrap"><table className="table"><thead><tr><th>User</th><th>Sign-in</th><th>Projects</th><th>Joined</th><th>Status</th><th></th></tr></thead><tbody>
        {data.users.map((u: any) => <tr key={u.id}><td><b>{u.name || "—"}</b><div className="small">{u.email}</div>{u.role === "admin" && <span className="badge red">admin</span>}</td><td className="small">{u.google ? "Google" : "Email"}{u.email_verified ? " · verified" : ""}</td><td>{u.projects}</td><td className="small">{fmtDate(u.created_at)}</td><td>{u.status}</td>
          <td className="row" style={{ gap: 4 }}><button className="btn btn-sm" onClick={async () => { if ((await ask({ title: "Create a password reset link?", message: "Only send it to the verified account holder.", confirmLabel: "Create link" })) === null) return; const r = await api(`/api/admin/users/${u.id}/reset-link`, { body: {} }); await ask({ title: "Reset link created", message: "It expires in 24 hours. Copy it and send it only to the account holder.", input: { label: "Reset link", initial: r.url, readOnly: true }, confirmLabel: "Done", cancelLabel: null }); }}>Reset link</button>
            <button className="btn btn-sm btn-danger" onClick={async () => { try { await api(`/api/admin/users/${u.id}`, { method: "PATCH", body: { status: u.status === "active" ? "suspended" : "active" } }); reload(); } catch (e) { toast((e as Error).message, "err"); } }}>{u.status === "active" ? "Suspend" : "Activate"}</button></td></tr>)}
      </tbody></table></div>}
    </div>
  );
}

function Tickets() {
  const { ask } = useApp();
  const { data, reload } = useAsync(() => api("/api/admin/tickets"), []);
  if (!data) return <Spinner />;
  return (
    <div className="stack-sm">
      {data.tickets.length === 0 && <p className="muted">No tickets.</p>}
      {data.tickets.map((t: any) => (
        <article key={t.id} className="card stack-sm">
          <div className="row between"><strong>{t.subject}</strong><span className="row"><span className={`badge ${t.category.includes("report") ? "red" : "blue"}`}>{t.category}</span><span className="badge">{t.status}</span></span></div>
          <div className="small">{t.name} · <a href={`mailto:${t.email}?subject=${encodeURIComponent("Re: " + t.subject)}`}>{t.email}</a> · {fmtDate(t.created_at)} · ref {t.id.slice(-8).toUpperCase()}</div>
          {t.reference_url && <div className="small">Page: <a href={t.reference_url} target="_blank" rel="noreferrer">{t.reference_url}</a></div>}
          <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{t.message}</p>
          {t.admin_note && <p className="small muted">Note: {t.admin_note}</p>}
          <div className="row">{["in_progress", "resolved", "closed"].filter((s) => s !== t.status).map((s) => <button key={s} className="btn btn-sm" onClick={async () => { const note = await ask({ title: `Mark ${s.replace("_", " ")}`, input: { label: "Internal note (optional)", multiline: true }, confirmLabel: "Save" }); if (note === null) return; await api(`/api/admin/tickets/${t.id}`, { method: "PATCH", body: { status: s, adminNote: note || undefined } }); reload(); }}>Mark {s.replace("_", " ")}</button>)}</div>
        </article>
      ))}
    </div>
  );
}

function Payments() {
  const { data } = useAsync(() => api("/api/admin/payments"), []);
  if (!data) return <Spinner />;
  return (
    <div className="stack">
      <h3>Payments</h3>{data.payments.length ? <div className="table-wrap"><table className="table"><thead><tr><th>When</th><th>User</th><th>Mode</th><th>Amount</th><th>Status</th></tr></thead><tbody>{data.payments.map((p: any) => <tr key={p.id}><td className="small">{fmtDate(p.created_at)}</td><td className="small">{p.email}</td><td>{p.mode}</td><td>{money(p.amount_cents, p.currency)}</td><td>{p.status}{p.review_reason && <div className="small" style={{ color: "var(--err)" }}>Needs review: {p.review_reason}</div>}</td></tr>)}</tbody></table></div> : <p className="muted">None yet.</p>}
      <h3>Checkout sessions</h3>{data.checkouts.length ? <div className="table-wrap"><table className="table"><tbody>{data.checkouts.map((c: any) => <tr key={c.id}><td className="small">{fmtDate(c.created_at)}</td><td>{c.site_type}</td><td>{usd(c.amount_cents)}</td><td>{c.mode}</td><td>{c.status}</td></tr>)}</tbody></table></div> : <p className="muted">None yet.</p>}
      <h3>Webhook events</h3>{data.webhooks.length ? <div className="table-wrap"><table className="table"><tbody>{data.webhooks.map((w: any) => <tr key={w.id}><td className="small">{fmtDate(w.received_at)}</td><td>{w.event_type}</td><td>{w.status}</td><td className="small">{w.error}</td></tr>)}</tbody></table></div> : <p className="muted">None received.</p>}
    </div>
  );
}

function Services() {
  const { toast } = useApp();
  const { data, reload } = useAsync(() => api("/api/admin/services"), []);
  if (!data) return <Spinner />;
  const act = async (path: string, ok: string) => { try { await api(path, { body: {} }); toast(ok); reload(); } catch (e) { toast((e as Error).message, "err"); } };
  return (
    <div className="stack">
      <div className="row">{data.sites.map((s: any) => <span key={s.state} className="badge">{s.state}: {s.n}</span>)}</div>
      {(() => {
        const h = data.health, old = (t: number | null) => t && Date.now() - t > 3 * 86400_000;
        const late = [
          h.lateRefunds && `${h.lateRefunds} refund(s) started over three weeks ago haven't finished.`,
          h.unknownRefunds && `${h.unknownRefunds} refund(s) don't match any payment here.`,
          h.unknownDisputes && `${h.unknownDisputes} bank dispute(s) don't match any payment here.`,
          h.waitingEmails && `${h.waitingEmails} email(s) couldn't be sent yet. They are tried again by themselves for three days.`,
          old(h.oldestAddressCheck) && `Connected addresses are being checked late: the oldest check was ${fmtDate(h.oldestAddressCheck)}.`,
          old(h.refundsChecked) && `Refunds were last read from the payment company on ${fmtDate(h.refundsChecked)}.`,
          h.hiddenTestSites && `${h.hiddenTestSites} site(s) were published on a test purchase and aren't shown, because payments are live.`,
        ].filter(Boolean);
        return late.length ? <div className="alert warn small"><b>Needs a look</b><ul style={{ margin: 0 }}>{late.map((x) => <li key={x as string}>{x}</li>)}</ul></div> : null;
      })()}
      <h3>Domain names</h3>{data.domains.length ? <div className="table-wrap"><table className="table"><thead><tr><th>Name</th><th>Customer</th><th>State</th><th>Until</th><th /></tr></thead><tbody>{data.domains.map((d: any) => <tr key={d.id}><td>{d.hostname}<div className="tiny muted">{d.source}{d.other_mode ? ` · ordered in ${d.mode ?? "an unknown"} mode, so it's left alone` : ""}</div></td><td className="small">{d.email}</td><td>{d.stage || d.status}{d.last_error && <div className="small" style={{ color: "var(--err)" }}>{d.last_error}</div>}</td><td className="small">{d.expires_at ? fmtDate(d.expires_at) : ""}</td><td>{d.hold_reason && d.stage !== "renew" && <button className="btn btn-sm" onClick={() => act(`/api/admin/domains/${d.id}/sorted`, "Marked as sorted out")}>Sorted out</button>}{d.stage === "renew" && <button className="btn btn-sm" onClick={() => act(`/api/admin/domains/${d.id}/renewed`, "Marked as renewed")}>I've renewed it</button>}{d.stage === "renew" && d.last_error && <button className="btn btn-sm" onClick={() => act(`/api/admin/domains/${d.id}/notrenewed`, "Marked as not renewed")}>Not renewing</button>}{d.stage === "registering" && d.last_error && <button className="btn btn-sm" onClick={() => act(`/api/admin/domains/${d.id}/retry`, "It will be tried again")}>Not registered: try again</button>}</td></tr>)}</tbody></table></div> : <p className="muted">None yet.</p>}
      <h3>Subscription and domain payments</h3>{data.orders.length ? <div className="table-wrap"><table className="table"><thead><tr><th>When</th><th>Customer</th><th>For</th><th>Amount</th><th>Status</th><th /></tr></thead><tbody>{data.orders.map((o: any) => <tr key={o.id}><td className="small">{fmtDate(o.created_at)}</td><td className="small">{o.email}</td><td>{o.kind}</td><td>{money(o.charge_minor, o.charge_currency)}</td><td>{o.status}{o.review_reason && <div className="small" style={{ color: "var(--err)" }}>{o.review_reason}</div>}</td><td>{o.review_reason && <div className="row">{o.applied_at ? <button className="btn btn-sm" onClick={() => act(`/api/admin/service-orders/${o.id}/sorted`, "Marked as sorted out")}>{o.status === "review" ? "I've refunded it" : "Sorted out"}</button> : <><button className="btn btn-sm" onClick={() => act(`/api/admin/service-orders/${o.id}/check`, "Looked up again")}>Check again</button><button className="btn btn-sm" onClick={() => act(`/api/admin/service-orders/${o.id}/close`, "Closed")}>Settled: close</button></>}</div>}</td></tr>)}</tbody></table></div> : <p className="muted">None yet.</p>}
    </div>
  );
}

function Orders() {
  const { data } = useAsync(() => api("/api/admin/orders"), []);
  if (!data) return <Spinner />;
  return data.orders.length ? <div className="table-wrap"><table className="table"><thead><tr><th>When</th><th>Store</th><th>#</th><th>Total</th><th>Status</th><th>Payment</th></tr></thead><tbody>{data.orders.map((o: any) => <tr key={o.id}><td className="small">{fmtDate(o.created_at)}</td><td>{o.store}{o.is_demo ? <span className="badge amber" style={{ marginLeft: 4 }}>demo</span> : null}</td><td>{o.number}</td><td>{money(o.total_cents, o.currency)}</td><td>{o.status}</td><td>{o.payment_status}</td></tr>)}</tbody></table></div> : <p className="muted">No orders.</p>;
}

function Settings() {
  const { toast } = useApp();
  const { data, reload } = useAsync(() => api("/api/admin/settings"), []);
  const [vals, setVals] = useState<Record<string, string> | null>(null);
  if (!data) return <Spinner />;
  const saved = Object.fromEntries(data.settings.map((s: { key: string; value: string }) => [s.key, s.value]));
  const LABELS: Record<string, string> = {
    hosting_fee_status: "Hosting fee status (not_set / announced / active)", hosting_fee_amount: "Hosting fee amount (approved figure only)", hosting_fee_amount_personal: "Hosting fee: personal sites (approved figure only)", hosting_fee_amount_business: "Hosting fee: business sites (approved figure only)", hosting_fee_amount_ecommerce: "Hosting fee: online stores (approved figure only)", hosting_fee_currency: "Hosting fee currency", hosting_fee_interval: "Hosting fee interval (e.g. month)",
    assistant_daily_token_budget: "Daily help assistant token budget (0 pauses the assistant)",
    domain_margin_cents: "Your margin on each domain name, in US cents (150 = $1.50)", ugx_per_usd: "Shillings per dollar for Mobile Money (empty = dollars only)",
    ai_monthly_budget_usd: "Most to spend on AI each month, in US dollars (0 pauses AI)",
    ai_daily_call_budget: "AI requests allowed per day across all customers; one suggestion can take two (0 pauses AI)",
    ai_generations_per_project: "AI suggestions allowed per site", free_previews_per_day: "Free previews per day", operator_display_name: "Operator name (internal, not shown publicly)", operator_status_note: "Operator status note (internal, not shown publicly)", support_email: "Public support email (leave empty if none)",
  };
  return (
    <form className="card stack" style={{ maxWidth: 720 }} onSubmit={async (e) => { e.preventDefault(); try { await api("/api/admin/settings", { method: "PUT", body: vals ?? {} }); toast("Settings saved"); setVals(null); reload(); } catch (er) { toast((er as Error).message, "err"); } }}>
      <div className="alert warn small">Setting the hosting status to “active” starts real subscriptions: 3 months included, then renewals. It needs the payment provider and email to be set up. Sites already online get at least 30 days' notice.</div>
      {Object.keys(LABELS).map((k) => <label key={k} className="field"><span>{LABELS[k]}</span><input value={vals?.[k] ?? saved[k] ?? ""} onChange={(e) => setVals({ ...vals, [k]: e.target.value })} /></label>)}
      <button className="btn btn-primary" style={{ justifySelf: "start" }}>Save settings</button>
    </form>
  );
}

function Audit() {
  const { data } = useAsync(() => api("/api/admin/audit"), []);
  if (!data) return <Spinner />;
  return <div className="table-wrap"><table className="table"><thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Target</th><th>Detail</th></tr></thead><tbody>{data.audit.map((a: any) => <tr key={a.id}><td className="small">{fmtDate(a.created_at)}</td><td className="small">{a.actor || "system"}</td><td>{a.action}</td><td className="small">{a.target_type} {a.target_id}</td><td className="tiny muted" style={{ maxWidth: 320, wordBreak: "break-all" }}>{a.detail_json}</td></tr>)}</tbody></table></div>;
}
