import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { api, fmtDate, money, usd, useApp, useAsync } from "../lib";
import { Spinner } from "../components/ui";
import { ugxTotal } from "../../shared/hosting";

// Publish page: the subscription (hosting included) and the customer's own web address.

export function useServices(id: string) {
  const s = useAsync(() => api(`/api/services/projects/${id}`), [id]);
  const [params, setParams] = useSearchParams();
  const { toast } = useApp();
  const order = params.get("order");
  // Back from the payment page: keep asking until the payment company has an answer.
  useEffect(() => {
    if (!order) return;
    let stop = false, tries = 0;
    const ask = async () => {
      if (stop) return;
      const r = await api(`/api/services/orders/${order}/check`, { body: {} }).catch(() => null);
      if (stop) return;
      if (r && r.status !== "pending") {
        if (r.status === "paid") toast("Payment received. Thank you!");
        else toast(r.status === "failed" ? "The payment didn't go through. Nothing was charged." : "We've received your payment and are checking it. We'll email you.", r.status === "failed" ? "err" : undefined);
        const p = new URLSearchParams(params); p.delete("order"); for (const k of ["status", "tx_ref", "transaction_id"]) p.delete(k); setParams(p, { replace: true });
        s.reload(); return;
      }
      if (++tries < 15) setTimeout(ask, 3000);
    };
    ask();
    return () => { stop = true; };
  }, [order]); // eslint-disable-line react-hooks/exhaustive-deps
  // While an address is being set up, refresh by itself for a few minutes.
  const settingUp = !!s.data?.domains.list.some((d: any) => (d.source === "purchased" ? ["register", "registering", "attach"].includes(d.stage) : d.status === "pending_tls"));
  useEffect(() => {
    if (!settingUp) return;
    let n = 0;
    const t = setInterval(() => { if (++n > 40) clearInterval(t); else s.reload(); }, 6000);
    return () => clearInterval(t);
  }, [settingUp]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...s, waiting: !!order };
}

/** On to the payment page, unless an earlier payment turned out to have gone through. */
const go = (r: { checkoutUrl?: string; paid?: boolean }, paid: () => void) => { if (r.paid) paid(); else window.location.href = r.checkoutUrl!; };
const EARLIER = "Your earlier payment went through, so there's nothing more to pay.";

/** What we show is what is charged: the amount goes with the order, and a different one is refused. */
const amounts = (cents: number, ugxPerUsd: number | null, currency: string) => ({ currency, expectedCents: cents, ...(currency === "UGX" && ugxPerUsd ? { expectedMinor: ugxTotal(cents, ugxPerUsd) } : {}) });
const inShillings = (cents: number, ugxPerUsd: number) => `Pay ${money(ugxTotal(cents, ugxPerUsd), "UGX")} (card or Mobile Money)`;

function Pay({ cents, ugxPerUsd, onPay, label, busy }: { cents: number; ugxPerUsd: number | null; onPay: (currency: string) => void; label: string; busy: boolean }) {
  return (
    <div className="row">
      <button className="btn btn-primary" disabled={busy} onClick={() => onPay("USD")}>{busy && <Spinner />} {label}</button>
      {ugxPerUsd && <button className="btn" disabled={busy} onClick={() => onPay("UGX")}>{inShillings(cents, ugxPerUsd)}</button>}
    </div>
  );
}

export function SubscriptionCard({ id, data, reload }: { id: string; data: any; reload: () => void }) {
  const { toast } = useApp();
  const [months, setMonths] = useState(3);
  const [auto, setAuto] = useState(false);
  const [busy, setBusy] = useState(false);
  const h = data?.hosting;
  if (!h?.active) return null;
  const run = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); } catch (e) { toast((e as Error).message, "err"); if ((e as { code?: string }).code === "price_changed" || (e as { code?: string }).code === "confirm_first") reload(); } setBusy(false); };
  const pay = (currency: string) => run(async () => { const r = await api(`/api/services/projects/${id}/hosting/pay`, { body: { months, ...amounts(h.monthlyCents * months, h.ugxPerUsd, currency), autoRenew: auto && months === 1 && currency === "USD" } }); go(r, () => { toast(EARLIER); reload(); }); });
  const badge = h.phase === "paused" ? ["Paused", ""] : h.phase === "grace" ? ["Renew soon", "amber"] : ["Active", "green"];
  return (
    <div className="card stack-sm">
      <div className="row between"><h2 style={{ fontSize: "1.1rem", margin: 0 }}>Subscription</h2>{h.startedAt && <span className={`badge ${badge[1]}`}>{badge[0]}</span>}</div>
      {!h.startedAt ? <p className="muted small" style={{ margin: 0 }}>Your first 3 months are included and start when you publish. After that it's {usd(h.monthlyCents)} a month, hosting included.</p> : (
        <>
          {h.phase === "paused" ? <div className="alert warn small">Your site is hidden from visitors because the subscription ended on {fmtDate(h.coveredUntil)}. Everything is saved. Renew to bring it back straight away.</div>
            : h.phase === "grace" ? <div className="alert warn small">Your subscription ended on {fmtDate(h.coveredUntil)}. Renew before {fmtDate(h.pausesAt)} to keep your site online.</div>
              : <p className="small" style={{ margin: 0 }}>{h.phase === "included" ? "Included with your site" : "Covered"} until <b>{fmtDate(h.coveredUntil)}</b>. {h.autoRenew && !h.askAgain ? `Then ${usd(h.monthlyCents)} a month on your card.` : "We won't charge you automatically."}</p>}
          {h.confirm && <div className="alert warn small stack-sm"><span>Your bank wants you to confirm this month's payment. Nothing has been taken yet. If you can't confirm it, you can pay another way here after {fmtDate(h.confirm.otherWayFrom)}.</span><a className="btn btn-sm btn-primary" style={{ justifySelf: "start" }} href={h.confirm.url}>Confirm payment</a></div>}
          {h.askAgain && <div className="alert warn small stack-sm"><span>The subscription is now {usd(h.monthlyCents)} a month. You agreed to {usd(h.card.agreedCents ?? 0)}, so we won't charge your card until you agree to the new price.</span><button className="btn btn-sm btn-primary" style={{ justifySelf: "start" }} disabled={busy} onClick={() => run(async () => { await api(`/api/services/projects/${id}/hosting/auto-renew`, { body: { on: true, expectedCents: h.monthlyCents } }); toast("Thank you. Your card renews at the new price."); reload(); })}>Agree to {usd(h.monthlyCents)} a month</button></div>}
          {h.canPay && !h.confirm && (
            <>
              <div className="seg" role="group" aria-label="How long to renew for" style={{ justifySelf: "start" }}>{h.terms.map((m: number) => <button key={m} type="button" aria-pressed={months === m} onClick={() => setMonths(m)}>{m === 12 ? "1 year" : `${m} month${m === 1 ? "" : "s"}`} · {usd(h.monthlyCents * m)}</button>)}</div>
              {months === 1 && h.savedCards && !h.autoRenew && <label className="check small"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Renew automatically every month on this card ({usd(h.monthlyCents)} a month). I can switch this off at any time.</label>}
              <Pay cents={h.monthlyCents * months} ugxPerUsd={h.ugxPerUsd} busy={busy} onPay={pay} label={`Pay ${usd(h.monthlyCents * months)}`} />
              <span className="tiny muted">Renewing early never loses days: the new time is added to the end.</span>
            </>
          )}
          {h.autoRenew && <div className="row between small"><span>Renews on your card{h.card?.last4 ? ` ending ${h.card.last4}` : ""}</span><button className="btn btn-sm" disabled={busy} onClick={() => run(async () => { await api(`/api/services/projects/${id}/hosting/auto-renew`, { body: { on: false } }); toast("Automatic renewal is off. You won't be charged again."); reload(); })}>Switch off</button></div>}
        </>
      )}
    </div>
  );
}

const REGISTRARS = ["GoDaddy", "Namecheap", "Cloudflare", "Hostinger", "Another company", "I'm not sure"];

export function AddressCard({ id, data, reload }: { id: string; data: any; reload: () => void }) {
  const [tab, setTab] = useState<"buy" | "own">("buy");
  if (!data) return <Spinner />;
  const d = data.domains;
  if (!d.buy && !d.connect) return <p className="muted small" style={{ margin: 0 }}>Your own address, like yourbusiness.com, is coming soon. Your site works at its free address above in the meantime.</p>;
  const mode = d.buy && d.connect ? tab : d.buy ? "buy" : "own";
  return (
    <div className="stack">
      {d.list.map((x: any) => <Address key={x.id} id={id} d={x} hosting={data.hosting} reload={reload} />)}
      {d.buy && d.connect && <div className="seg" role="group" aria-label="Your own address" style={{ justifySelf: "start" }}><button aria-pressed={mode === "buy"} onClick={() => setTab("buy")}>Get a new address</button><button aria-pressed={mode === "own"} onClick={() => setTab("own")}>I already have one</button></div>}
      {mode === "buy" ? <Buy id={id} ugxPerUsd={data.hosting.ugxPerUsd} reload={reload} /> : <Connect id={id} reload={reload} />}
    </div>
  );
}

function Address({ id, d, hosting, reload }: { id: string; d: any; hosting: any; reload: () => void }) {
  const { toast, ask } = useApp();
  const [busy, setBusy] = useState("");
  const [help, setHelp] = useState(false);
  const [from, setFrom] = useState("");
  const run = async (what: string, fn: () => Promise<void>) => { setBusy(what); try { await fn(); } catch (e) { toast((e as Error).message, "err"); } setBusy(""); };
  const live = d.status === "active";
  const bought = d.source === "purchased";
  const url = `https://${bought ? "www." : ""}${d.hostname}`;
  const copy = (t: string) => { navigator.clipboard?.writeText(t); toast("Copied"); };
  if (bought && d.stage === "pay") return null;
  return (
    <div className="stack-sm" style={{ borderBottom: "1px solid var(--line)", paddingBottom: "1rem" }}>
      <div className="row between"><b>{d.hostname}</b><span className={`badge ${live ? "green" : d.status === "failed" ? "" : "amber"}`}>{live ? "✓ Live" : d.status === "failed" ? "Couldn't be registered" : bought ? "Setting up" : d.status === "pending_tls" ? "Almost ready" : "One step left"}</span></div>
      {live && <a className="small" href={url} target="_blank" rel="noreferrer">{url}</a>}
      {bought && !live && d.status !== "failed" && <p className="small muted" style={{ margin: 0 }}>We're registering it and connecting it to your site. This usually takes a few minutes, and we'll email you. There's nothing for you to do.</p>}
      {d.status === "failed" && <div className="alert warn small">{d.problem} You haven't lost anything: our team will refund you or help you choose another name.</div>}
      {bought && live && d.expiresAt && <div className="row between small"><span className="muted">{d.stage === "renew" ? "Renewal paid, being processed." : `Yours until ${fmtDate(d.expiresAt)}`}</span>{d.stage !== "renew" && hosting.currencies.length > 0 && <span className="row">{hosting.currencies.map((cur: string) => <button key={cur} className="btn btn-sm" disabled={!!busy} onClick={() => run("renew", async () => { const r = await api(`/api/services/projects/${id}/domains/${d.id}/renew`, { body: amounts(d.renewalCents, hosting.ugxPerUsd, cur) }); go(r, () => { toast(EARLIER); reload(); }); })}>Renew 1 year · {cur === "UGX" ? money(ugxTotal(d.renewalCents, hosting.ugxPerUsd), "UGX") : usd(d.renewalCents)}</button>)}</span>}</div>}
      {!bought && !live && (
        <>
          {d.status === "pending_tls" ? <p className="small muted" style={{ margin: 0 }}>We found your record. The security certificate is being issued, usually within a few minutes. We'll keep checking.</p> : (
            <>
              <p className="small" style={{ margin: 0 }}>Where you bought the name, open its <b>DNS</b> settings and add this one record:</p>
              <table className="table small"><tbody>
                <tr><td>Type</td><td><b>CNAME</b></td><td /></tr>
                <tr><td>Name</td><td><code>{d.hostname.split(".")[0]}</code></td><td><button className="btn btn-sm" onClick={() => copy(d.hostname.split(".")[0])}>Copy</button></td></tr>
                <tr><td>Value</td><td><code style={{ wordBreak: "break-all" }}>{d.target}</code></td><td><button className="btn btn-sm" onClick={() => copy(d.target)}>Copy</button></td></tr>
              </tbody></table>
              {d.problem && <p className="tiny muted" style={{ margin: 0 }}>{d.problem}</p>}
            </>
          )}
          <div className="row">
            <button className="btn btn-sm btn-primary" disabled={!!busy} onClick={() => run("check", async () => { const r = await api(`/api/services/projects/${id}/domains/${d.id}/check`, { body: {} }); if (r.domain.status === "active") toast(`${d.hostname} is live!`); reload(); })}>{busy === "check" && <Spinner />} Check now</button>
            <button className="btn btn-sm" onClick={() => setHelp(!help)} aria-expanded={help}>Do it for me</button>
            <button className="btn btn-sm btn-ghost" disabled={!!busy} onClick={async () => (await ask({ title: `Remove ${d.hostname}?`, message: "Your site stays online at its free address.", confirmLabel: "Remove" })) !== null && run("rm", async () => { await api(`/api/services/projects/${id}/domains/${d.id}`, { method: "DELETE" }); reload(); })}>Remove</button>
          </div>
          {help && (
            <form className="stack-sm" onSubmit={(e) => { e.preventDefault(); run("help", async () => { await api(`/api/services/projects/${id}/domains/${d.id}/help`, { body: { registrar: from } }); setHelp(false); toast("Thanks. Our team will contact you to finish this."); }); }}>
              <label className="field"><span>Where did you buy the name?</span><select value={from} onChange={(e) => setFrom(e.target.value)} required><option value="">Choose</option>{REGISTRARS.map((r) => <option key={r}>{r}</option>)}</select></label>
              <span className="tiny muted">We'll never ask for your password.</span>
              <button className="btn btn-sm btn-primary" style={{ justifySelf: "start" }} disabled={busy === "help"}>Ask our team to do it</button>
            </form>
          )}
        </>
      )}
      {!bought && live && <div className="row"><button className="btn btn-sm btn-ghost" disabled={!!busy} onClick={async () => (await ask({ title: `Disconnect ${d.hostname}?`, message: "Visitors to that address will no longer see your site. It stays online at its free address.", confirmLabel: "Disconnect", danger: true })) !== null && run("rm", async () => { await api(`/api/services/projects/${id}/domains/${d.id}`, { method: "DELETE" }); reload(); })}>Disconnect</button></div>}
    </div>
  );
}

function Connect({ id, reload }: { id: string; reload: () => void }) {
  const { toast } = useApp();
  const [host, setHost] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form className="stack-sm" onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await api(`/api/services/projects/${id}/domains/connect`, { body: { hostname: host } }); setHost(""); reload(); } catch (er) { toast((er as Error).message, "err"); } setBusy(false); }}>
      <label className="field"><span>The address you own</span><input className="input" placeholder="yourbusiness.com" value={host} onChange={(e) => setHost(e.target.value)} autoCapitalize="none" autoCorrect="off" required /></label>
      <button className="btn btn-primary" style={{ justifySelf: "start" }} disabled={busy}>{busy && <Spinner />} Connect it</button>
    </form>
  );
}

function Buy({ id, ugxPerUsd, reload }: { id: string; ugxPerUsd: number | null; reload: () => void }) {
  const { toast, me } = useApp();
  const [q, setQ] = useState("");
  const [list, setList] = useState<any[] | null>(null);
  const [pick, setPick] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [agree, setAgree] = useState(false);
  const [f, setF] = useState({ name: me?.name || "", organization: "", email: me?.email || "", phone: "+", address: "", city: "", region: "", postcode: "", country: "UG" });
  const countries = useMemo(() => {
    const names = new Intl.DisplayNames(["en"], { type: "region" }), out: [string, string][] = [];
    for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) { const code = String.fromCharCode(a, b); const n = names.of(code); if (n && n !== code && !/^(EU|EZ|UN|XA|XB|ZZ|QO)$/.test(code)) out.push([code, n]); }
    return out.sort((x, y) => x[1].localeCompare(y[1]));
  }, []);
  const run = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); } catch (e: any) { toast(e.message, "err"); if (e.code === "price_changed") reload(); if (e.data?.priceCents) setPick({ ...pick, priceCents: e.data.priceCents }); } setBusy(false); };
  const field = (k: keyof typeof f, label: string, x: Record<string, unknown> = {}) => <label className="field"><span>{label}</span><input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} required {...x} /></label>;
  const buy = (currency: string) => run(async () => { const r = await api(`/api/services/projects/${id}/domains/buy`, { body: { name: pick.name, ...amounts(pick.priceCents, ugxPerUsd, currency), contact: f, agree } }); go(r, () => { toast(EARLIER); reload(); }); });
  if (pick) return (
    <div className="stack-sm">
      <div className="row between"><b>{pick.name}</b><button className="btn btn-sm btn-ghost" onClick={() => setPick(null)}>Choose another</button></div>
      <p className="small muted" style={{ margin: 0 }}>{usd(pick.priceCents)} for the first year, then {usd(pick.renewalCents)} a year. The name is registered to you, so these details must be real. We connect it to your site automatically.</p>
      <form className="stack-sm" id="own-address" onSubmit={(e) => { e.preventDefault(); buy((e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") || "USD"); }}>
        {field("name", "Your full name", { autoComplete: "name" })}
        {field("organization", "Business name (optional)", { required: false, autoComplete: "organization" })}
        {field("email", "Email", { type: "email", autoComplete: "email" })}
        {field("phone", "Phone with country code", { type: "tel", autoComplete: "tel", placeholder: "+256 700 000000" })}
        {field("address", "Street or plot", { autoComplete: "street-address" })}
        <div className="grid-2">{field("city", "Town or city", { autoComplete: "address-level2" })}{field("region", "District or state", { autoComplete: "address-level1" })}</div>
        <div className="grid-2">{field("postcode", "Postcode (00000 if none)", { autoComplete: "postal-code" })}<label className="field"><span>Country</span><select value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })}>{countries.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></label></div>
        <label className="check small"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} required /> <span><b>{pick.name}</b> is spelled correctly. Once registered, a name can't be changed or refunded.</span></label>
        <div className="row"><button className="btn btn-primary" value="USD" disabled={busy}>{busy && <Spinner />} Pay {usd(pick.priceCents)}</button>{ugxPerUsd && <button className="btn" value="UGX" disabled={busy}>{inShillings(pick.priceCents, ugxPerUsd)}</button>}</div>
        <span className="tiny muted">After you pay, look for an email asking you to confirm your address and click its link.</span>
      </form>
    </div>
  );
  return (
    <div className="stack-sm">
      <form className="row" onSubmit={(e) => { e.preventDefault(); run(async () => { setList((await api(`/api/services/domains/search?q=${encodeURIComponent(q)}`)).results); }); }}>
        <input className="input" style={{ flex: 1, minWidth: 160 }} aria-label="Find a name" placeholder="Your business name" value={q} onChange={(e) => setQ(e.target.value)} minLength={2} required /><button className="btn btn-primary" disabled={busy}>{busy ? <Spinner /> : "Find a name"}</button>
      </form>
      {list && (list.length === 0 ? <p className="small muted" style={{ margin: 0 }}>Nothing found. Try a shorter name.</p> : <ul className="stack-sm" style={{ listStyle: "none", margin: 0, padding: 0 }}>{list.map((o) => <li key={o.name} className="row between small"><span style={{ wordBreak: "break-all" }}>{o.name}</span>{o.available ? <button className="btn btn-sm" onClick={() => { setPick(o); setAgree(false); }}>{usd(o.priceCents)} a year · Choose</button> : <span className="muted">Taken</span>}</li>)}</ul>)}
    </div>
  );
}

export function ServiceHistory({ orders }: { orders: any[] }) {
  const done = orders.filter((o) => !["created", "expired"].includes(o.status));
  if (!done.length) return null;
  const what: Record<string, string> = { hosting: "Subscription", domain_registration: "Web address", domain_renewal: "Address renewal" };
  const state: Record<string, string> = { paid: "Paid", redirected: "Not finished", failed: "Failed", refunded: "Refunded", review: "Being checked" };
  return <div className="card stack-sm"><h2 style={{ fontSize: "1.1rem", margin: 0 }}>Subscription and address payments</h2>{done.map((o) => <div key={o.id} className="small row between"><span>{fmtDate(o.created_at)} · {what[o.kind]}{o.kind === "hosting" ? `, ${o.months} month${o.months === 1 ? "" : "s"}` : ""}</span><span>{money(o.charge_minor, o.charge_currency)} · <b>{state[o.status]}</b></span></div>)}</div>;
}
