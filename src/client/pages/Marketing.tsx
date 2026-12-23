import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useNavigationType, useSearchParams } from "react-router";
import { api, hostingLine, hostingPrice, keptTemplates, loadTemplates, useApp, usd } from "../lib";
import { Field, Icon, Modal, SiteThumb, Spinner } from "../components/ui";
import { ownAddressNote, PLANS, TEMPLATE_COUNT } from "../../shared/pricing";
import { GOALS, type GoalKey } from "../../shared/taste";
import { startIntent } from "./Home";

export function Pricing() {
  const { me, config } = useApp();
  const nav = useNavigate();
  const hp = hostingPrice(config);
  return (
    <main id="main" className="section">
      <div className="container">
        <div className="section-head"><span className="eyebrow">Pricing</span><h1 style={{ fontSize: "clamp(2.2rem,4.5vw,3.4rem)" }}>Simple pricing</h1><p>A one-time fee to build and publish your website, then {hp.range} per site per {hp.interval} with hosting included, depending on the site type. Preview everything free before you pay.</p></div>
        <div className="grid-3" style={{ alignItems: "stretch" }}>
          {Object.values(PLANS).map((p) => (
            <article key={p.type} className={`card plan ${p.type === "business" ? "featured" : ""}`}>
              <h2 style={{ fontSize: "1.35rem", margin: 0 }}>{p.name}</h2>
              <div className="price">{usd(p.priceCents)} <small>USD, one-time build fee</small></div>
              <p className="small" style={{ margin: "0 0 .6rem" }}>{hostingLine(config, p.type)}</p>
              <p className="muted" style={{ margin: 0 }}>{p.summary}</p>
              <ul>{p.includes.map((x) => <li key={x}>{x}</li>)}</ul>
              <button className={`btn ${p.type === "business" ? "btn-primary" : ""} btn-lg`} onClick={() => { startIntent(p.type, "", ""); nav(me ? `/dashboard/new?type=${p.type}` : `/signup?next=${encodeURIComponent(`/dashboard/new?type=${p.type}`)}`); }}>Start free preview</button>
            </article>
          ))}
        </div>
        <div className="grid-2" style={{ marginTop: "2.5rem" }}>
          <div className="card">
            <h3>What the one-time build fee covers</h3>
            <p className="muted small">Creating your website with our builder and templates, setting up your web address, publishing, unlimited manual editing and republishing, and your data export. AI suggestions are limited to {config?.ai.perProjectLimit ?? 20} per site (manual editing is unlimited).</p>
          </div>
          <div className="card">
            <h3>Subscription, hosting included: {hp.range} per site per {hp.interval}</h3>
            <p className="small" style={{ margin: "0 0 .5rem" }}><strong>{hp.byType.personal}</strong> personal · <strong>{hp.byType.business}</strong> business · <strong>{hp.byType.ecommerce}</strong> online store, per site per {hp.interval}.</p>
            <p className="muted small">
              Keeps your site online at its web address over secure https, with backups, security and platform updates, and support. {hp.notice}
              {" "}Your web address is set up automatically. {ownAddressNote(config?.domains)}
            </p>
          </div>
        </div>
        <p className="center muted small" style={{ marginTop: "2rem" }}>Payment: {config?.payments.configured ? (config.payments.mode === "test" ? "checkout is in test mode — no real charges are possible yet." : "secure card checkout.") : "online checkout is opening soon. You can build and preview your site today."} See our <Link to="/refunds">Refund &amp; Cancellation Policy</Link>.</p>
      </div>
    </main>
  );
}

type Tpl = { id: string; name: string; type: string; tier: string; styles: string[]; industries: string[]; description: string; colors: Record<string, string>; locked: boolean; fontHeading: string; category: string | null; goals: GoalKey[]; rank: "signature" | "premium" | "standard"; layout: string | null };
type Cat = { key: string; label: string };

const RANK_ORDER = { signature: 0, premium: 1, standard: 2 } as const;
/** 3D templates lead their site type within the same rank, so they are seen without "See more". */
const is3d = (t: { styles: string[] }) => (t.styles.includes("3d") ? 1 : 0);
/** Cards shown before "See more": the best few first (owner rule, 24 Nov 2026). */
const FIRST = 12;
/** Online stores lead everywhere, then business, then personal (owner, 29 Nov 2026; was business first). */
const TYPE_ORDER: Record<string, number> = { ecommerce: 0, business: 1, personal: 2 };

export function TemplateGallery({ embedded, onPick, type: fixedType, selected, initialType, showcase, featured }: { embedded?: boolean; onPick?: (id: string) => void; type?: string; selected?: string; initialType?: string; showcase?: number; featured?: Record<string, string[]> }) {
  // The gallery remembers its filters, how far it was opened and where the visitor was, for as long as the tab is open.
  // Coming back (Back button, or reopening it inside the builder) continues from there; a fresh visit starts at the top.
  const memory = showcase ? null : `is_gallery:${fixedType ?? "all"}`;
  const back = useNavigationType() === "POP";
  const [kept] = useState<{ type?: string; cat?: string; style?: string; goal?: string; limit?: number; y?: number } | null>(() => { try { return memory && (embedded || back) ? JSON.parse(sessionStorage.getItem(memory) || "null") : null; } catch { return null; } });
  const [list, setList] = useState<Tpl[]>(() => (keptTemplates()?.templates as Tpl[]) ?? []);
  const [cats, setCats] = useState<Cat[]>(() => (keptTemplates()?.categories as Cat[]) ?? []);
  const [signedIn, setSignedIn] = useState(() => keptTemplates()?.signedIn ?? false);
  // The kept list may be from before they signed in or out. Who they are now decides what is open to them.
  const { me, loading } = useApp();
  const member = loading ? signedIn : !!me;
  const [failed, setFailed] = useState(false);
  const [type, setType] = useState(fixedType ?? kept?.type ?? initialType ?? "all");
  const [cat, setCat] = useState(kept?.cat ?? "all");
  const [style, setStyle] = useState(kept?.style ?? "all");
  const [goal, setGoal] = useState(kept?.goal ?? "all");
  const [limit, setLimit] = useState(showcase ?? kept?.limit ?? FIRST);
  const [open, setOpen] = useState<Tpl | null>(null);
  const here = useRef(true);
  const load = () => { setFailed(false); loadTemplates().then((r) => { if (!here.current) return; setList(r.templates as Tpl[]); setCats((r.categories ?? []) as Cat[]); setSignedIn(r.signedIn); }).catch(() => { if (here.current) setFailed(true); }); };
  useEffect(() => { here.current = true; load(); return () => { here.current = false; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } setLimit(showcase ?? FIRST); }, [type, cat, style, goal, showcase]);
  const remember = useRef(() => {});
  remember.current = () => { if (memory) try { sessionStorage.setItem(memory, JSON.stringify({ type, cat, style, goal, limit, y: embedded ? 0 : lastY.current })); } catch { /* storage off */ } };
  const lastY = useRef(kept?.y ?? 0);
  useEffect(() => {
    if (!memory || embedded) return;
    let queued = 0;
    const onScroll = () => { if (!queued) queued = window.setTimeout(() => { queued = 0; lastY.current = window.scrollY; remember.current(); }, 150); };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { window.removeEventListener("scroll", onScroll); window.clearTimeout(queued); };
  }, [memory, embedded]);
  useEffect(() => { if (list.length) remember.current(); }, [type, cat, style, goal, limit, list.length]);
  // Once the cards are back on the page, return to the same place.
  useLayoutEffect(() => { if (list.length && kept?.y && !embedded) window.scrollTo(0, kept.y); }, [list.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const ofType = useMemo(() => list.filter((t) => type === "all" || t.type === type).map((t) => ({ ...t, locked: t.tier === "member" && !member })), [list, type, member]);
  const store = type === "ecommerce";
  const usedCats = useMemo(() => cats.filter((c) => ofType.some((t) => t.category === c.key)), [cats, ofType]);
  // "3d" always gets a filter button, first after "Any style" (owner, 28 Nov 2026).
  // Shops filter by category; their only style choice is 3D, which combines with the category.
  const goals = GOALS.filter((g) => ofType.some((t) => t.goals?.includes(g.key)));
  const styles = useMemo(() => {
    const all = [...new Set(ofType.flatMap((t) => t.styles))];
    return store ? ["all", ...all.filter((x) => x === "3d")] : ["all", ...all.filter((x) => x === "3d"), ...all.filter((x) => x !== "3d")].slice(0, 12);
  }, [ofType, store]);
  const sorted = ofType
    .filter((t) => (!store || cat === "all" || t.category === cat) && (style === "all" || t.styles.includes(style)) && (goal === "all" || t.goals?.includes(goal as GoalKey)))
    .map((t, i) => ({ t, i }))
    .sort((a, b) => RANK_ORDER[a.t.rank] - RANK_ORDER[b.t.rank] || (TYPE_ORDER[a.t.type] ?? 9) - (TYPE_ORDER[b.t.type] ?? 9) || is3d(b.t) - is3d(a.t) || a.i - b.i)
    .map((x) => x.t);
  // A hand-picked set for this kind of site (landing page), in the owner's chosen order.
  const picks = featured?.[type]?.map((id) => sorted.find((t) => t.id === id)).filter((t): t is Tpl => !!t);
  const head = picks?.length ? picks.slice(0, limit) : sorted.slice(0, limit);
  const sel = sorted.find((t) => t.id === selected);
  // Keep the currently selected template visible even when it is past the first few.
  const shown = sel && !head.includes(sel) ? [...head, sel] : head;
  const hidden = sorted.length - shown.length;
  const catLabel = (k: string) => cats.find((c) => c.key === k)?.label ?? k;
  return (
    <>
      {!fixedType && (
        <div className="filters" role="group" aria-label="Filter by site type">
          {(showcase ? [["ecommerce", "Online store"], ["business", "Business"], ["personal", "Personal"]] : [["all", "All"], ["ecommerce", "Online store"], ["business", "Business"], ["personal", "Personal"]]).map(([k, l]) => <button key={k} aria-pressed={type === k} onClick={() => { setType(k); setCat("all"); setStyle("all"); setGoal("all"); }}>{l}</button>)}
        </div>
      )}
      {!showcase && goals.length > 1 && (
        <div className="filters" role="group" aria-label="Filter by what your site should do" style={{ marginTop: fixedType ? 0 : "-1rem" }}>
          <button aria-pressed={goal === "all"} onClick={() => setGoal("all")}>Any goal</button>
          {goals.map((g) => <button key={g.key} aria-pressed={goal === g.key} onClick={() => setGoal(g.key)}>{g.label}</button>)}
        </div>
      )}
      {store && !showcase && usedCats.length > 1 && (
        <div className="filters cat-tabs" role="group" aria-label="Filter by shop category" style={{ marginTop: fixedType ? 0 : "-1rem" }}>
          <button aria-pressed={cat === "all"} onClick={() => setCat("all")}>All shops</button>
          {usedCats.map((c) => <button key={c.key} aria-pressed={cat === c.key} onClick={() => setCat(c.key)}>{c.label} <span className="muted">{ofType.filter((t) => t.category === c.key).length}</span></button>)}
        </div>
      )}
      {!showcase && styles.length > 1 && (
        <div className="filters" role="group" aria-label="Filter by style" style={{ marginTop: fixedType ? 0 : "-1rem" }}>
          {styles.map((s) => <button key={s} aria-pressed={style === s} onClick={() => setStyle(s)} style={{ fontSize: ".85rem", padding: ".3rem .8rem" }}>{s === "all" ? "Any style" : s === "3d" ? "3D" : s}</button>)}
        </div>
      )}
      {!member && list.some((t) => t.tier === "member") && <p className="muted small" style={{ marginTop: "-.5rem", marginBottom: "1.5rem" }}>Templates marked “Member” unlock when you <Link to="/signup">sign up free</Link> or sign in with Google.</p>}
      {!list.length && failed && (
        <div className="card stack-sm" role="alert" style={{ textAlign: "center", padding: "2rem", marginBottom: "1.5rem" }}>
          <p style={{ margin: 0 }}>The templates didn't load. Check your connection, then try again.</p>
          <div className="row" style={{ justifyContent: "center" }}><button className="btn btn-primary" onClick={load}>Try again</button></div>
        </div>
      )}
      {!list.length && !failed && <p className="sr-only" role="status">Loading templates</p>}
      <div className="grid-3">
        {!list.length && !failed && Array.from({ length: showcase ?? 6 }, (_, i) => <div key={i} className="card tpl-wait" aria-hidden="true"><i /><b /><b /></div>)}
        {shown.map((t) => (
          <article key={t.id} className={`card hover tpl-card ${selected === t.id ? "plan featured" : ""}`}>
            <SiteThumb src={`/api/templates/${t.id}/preview/`} title={`${t.name} template preview`} picture={`/thumbs/${t.id}.webp`} live={t.styles.includes("3d")} />
            <div className="meta stack-sm">
              <div className="row between"><strong style={{ fontFamily: "var(--font-h)", fontSize: "1.1rem" }}>{t.name}</strong><div className="swatches" aria-hidden="true">{["bg", "primary", "accent", "text"].map((k) => <i key={k} style={{ background: t.colors[k] }} />)}</div></div>
              <p className="muted small" style={{ margin: 0 }}>{t.description}</p>
              <div className="row">
                {t.styles.includes("3d") && <span className="badge rank-sig">3D</span>}
                {t.rank === "signature" ? <span className="badge rank-sig">Signature</span> : t.rank === "premium" ? <span className="badge">Premium</span> : null}
                {t.tier === "member" ? <span className="badge amber">Member</span> : <span className="badge green">Free to all</span>}
                <span className="badge">{t.category ? catLabel(t.category) : t.type === "ecommerce" ? "Online store" : t.type[0].toUpperCase() + t.type.slice(1)}</span>
              </div>
              <div className="row" style={{ marginTop: ".4rem" }}>
                {t.locked ? <Link to="/signup?next=%2Ftemplates" className="btn btn-primary btn-sm">Unlock free</Link> : <button className="btn btn-sm" onClick={() => setOpen(t)}>Preview</button>}
                {onPick && !t.locked && <button className="btn btn-primary btn-sm" onClick={() => onPick(t.id)} aria-pressed={selected === t.id}>{selected === t.id ? "Selected ✓" : "Use this template"}</button>}
                {!onPick && !t.locked && !embedded && <Link className="btn btn-primary btn-sm" to={`/dashboard/new?type=${t.type}&template=${t.id}`}>Use template</Link>}
              </div>
            </div>
          </article>
        ))}
      </div>
      <div className="center" style={{ marginTop: "2rem" }}>
        {!!list.length && !sorted.length && <p>No template matches all of those. <button className="btn btn-sm" onClick={() => { setCat("all"); setStyle("all"); setGoal("all"); }}>Clear filters</button></p>}
        <p className="muted small" aria-live="polite">Showing {shown.length} of {sorted.length} templates</p>
        {showcase ? <Link className="btn btn-primary" to={`/templates`}>See all {list.length} templates</Link>
          : hidden > 0 && <button className="btn" onClick={() => setLimit((n) => n + FIRST)}>See more templates ({hidden} more)</button>}
      </div>
      {open && (
        <Modal title={`${open.name} — sample content`} onClose={() => setOpen(null)} wide>
          <div className="browser" style={{ height: "70vh" }}><div className="chrome"><i /><i /><i /><span className="url">Template preview with fictional sample content</span></div><iframe src={`/api/templates/${open.id}/preview/`} title={`${open.name} preview`} style={{ width: "100%", height: "calc(70vh - 36px)", border: 0 }} /></div>
        </Modal>
      )}
    </>
  );
}

export function Templates() {
  return (
    <main id="main" className="section">
      <div className="container">
        <div className="section-head"><span className="eyebrow">Template gallery</span><h1 style={{ fontSize: "clamp(2.2rem,4.5vw,3.4rem)" }}>Complete sites, ready for your content</h1><p>Every template is a full, working site: every page designed, responsive, accessible and editable. Signature designs are shown first. Previews use fictional sample content.</p></div>
        <TemplateGallery />
      </div>
    </main>
  );
}

export function HowItWorks() {
  const { me, config } = useApp();
  return (
    <main id="main" className="section">
      <div className="narrow">
        <div className="section-head"><span className="eyebrow">How it works</span><h1 style={{ fontSize: "clamp(2.2rem,4.5vw,3.4rem)" }}>What happens when you build with us</h1></div>
        <div className="alert info" style={{ marginBottom: "1.25rem" }}><strong>Do it all from your phone.</strong> Every step below works in your phone's web browser: build, edit, preview, publish and manage your site and store. No app to install and no computer needed.</div>
        <div className="stack" style={{ gap: "1.25rem" }}>
          {[
            ["1. Choose your website type", "Personal ($20), Business ($25) or E-commerce ($100). Each has its own guided questions. The store setup is the most detailed because it covers products, stock, delivery, payments and policies."],
            ["2. Answer guided questions", "Add your bio, services or products, photos, contact details and preferences. Upload your own images, or choose openly licensed photos with attribution handled for you. Answers save automatically, so you can come back later."],
            ["3. Pick a template or paste an inspiration link", `Choose from ${TEMPLATE_COUNT} complete templates for businesses, people and online stores (browse them all; a free account opens them in full). Or paste a website you admire: we open it, measure its layout, colours, fonts, spacing and shapes, and build yours to follow them with your own words and pictures. We never take its text, images, logo or code.`],
            ["4. Generate & preview", "Your site is built from your answers using our template engine. Optional AI can polish your wording, and is told to use only what you wrote. You check everything before it goes live. Preview it privately on desktop, tablet and mobile."],
            ["5. Edit and refine", "Change text, images, colours, fonts and layout, reorder sections, add pages, or type requests like “use more space” or “make it more elegant”. Every change can be undone, and checkpoints are kept."],
            ["6. Pick your web address", "Choose the name for your site's address, for example /s/your-business. We check that it's free and set it up automatically with a secure https connection when you publish, so there's nothing to configure. " + ownAddressNote(config?.domains)],
            ["7. Publish", `Pay the one-time build fee and your site goes live instantly. ${config?.hosting.status === "active" ? `Your first 3 months of hosting are included. After that the subscription is ${hostingPrice(config).range} a month depending on the site type, and you can stop any time.` : `The subscription, with hosting included, is then ${hostingPrice(config).range} per site per month depending on the site type, billed monthly once you agree to the plan, and you can cancel any time.`} Publishing is unlocked only by a confirmed payment.`],
            ["8. Manage", "Leads, quote requests and store orders arrive in your dashboard. Update your site at any time; earlier versions can be restored. Export your site whenever you like."],
          ].map(([h, d]) => <article className="card" key={h}><h2 style={{ fontSize: "1.25rem" }}>{h}</h2><p className="muted" style={{ margin: 0 }}>{d}</p></article>)}
        </div>
        <div className="alert info" style={{ marginTop: "2rem" }}><strong>Current stage:</strong> builder, previews, editing, path-based publishing, forms and store orders are live. Online card payments inside customer stores and custom domains are in development and are clearly marked as unavailable until ready.</div>
        <div className="center" style={{ marginTop: "2rem" }}><Link className="btn btn-primary btn-lg" to={me ? "/dashboard/new" : "/signup"}>Start your free preview</Link></div>
      </div>
    </main>
  );
}

export function Contact() {
  const { me, config } = useApp();
  const [params] = useSearchParams();
  const [form, setForm] = useState({ category: params.get("topic") || "general", name: me?.name || "", email: me?.email || "", subject: "", message: "", referenceUrl: "", website: "" });
  const [t] = useState(Date.now());
  const [state, setState] = useState<{ ok?: string; err?: string; busy?: boolean }>({});
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setState({ busy: true });
    try { const r = await api("/api/support", { body: { ...form, elapsed: Date.now() - t } }); setState({ ok: `${r.message} Reference: ${r.reference}` }); setForm({ ...form, subject: "", message: "", referenceUrl: "" }); }
    catch (er) { setState({ err: (er as Error).message }); }
  };
  const report = form.category === "ip_report" || form.category === "abuse_report";
  return (
    <main id="main" className="section">
      <div className="container grid-2" style={{ gap: "3rem", alignItems: "start" }}>
        <div>
          <span className="eyebrow">Contact &amp; support</span>
          <h1 style={{ fontSize: "clamp(2.2rem,4.5vw,3.2rem)" }}>We're here to help</h1>
          <p className="muted">Questions about building your site, billing, a refund, privacy, or a problem with content on a site we host? Send us a message and we'll reply by email, usually within 2 business days.</p>
          <div className="stack-sm" style={{ marginTop: "1.5rem" }}>
            <div className="card"><strong>Report content or copyright</strong><p className="muted small" style={{ margin: ".3rem 0 0" }}>Choose “Copyright / IP report” or “Abuse report”, include the exact page address and explain the issue. We review every report and can take sites offline.</p></div>
            {config?.operator.supportEmail && <div className="card"><strong>Email us</strong><p className="muted small" style={{ margin: ".3rem 0 0" }}>{config.operator.supportEmail}</p></div>}
          </div>
        </div>
        <form className="card stack" onSubmit={submit} noValidate>
          <Field label="Topic"><select value={form.category} onChange={set("category")}>{[["general", "General question"], ["sales", "Before buying"], ["billing", "Billing & refunds"], ["technical", "Technical help"], ["privacy", "Privacy / my data"], ["ip_report", "Copyright / IP report"], ["abuse_report", "Abuse report"]].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          <div className="grid-2" style={{ gap: "1rem" }}><Field label="Your name"><input required value={form.name} onChange={set("name")} autoComplete="name" maxLength={80} /></Field><Field label="Email"><input type="email" required value={form.email} onChange={set("email")} autoComplete="email" maxLength={200} /></Field></div>
          <Field label="Subject"><input required value={form.subject} onChange={set("subject")} maxLength={160} /></Field>
          {report && <Field label="Address of the page concerned" help="The full link to the page on a site we host."><input value={form.referenceUrl} onChange={set("referenceUrl")} placeholder="https://…/s/site-name/" maxLength={600} /></Field>}
          <Field label="Message"><textarea required value={form.message} onChange={set("message")} maxLength={5000} /></Field>
          <div style={{ position: "absolute", left: -10000 }} aria-hidden="true"><label>Leave empty<input tabIndex={-1} value={form.website} onChange={set("website")} autoComplete="off" /></label></div>
          {state.ok && <div className="alert ok" role="status">{state.ok}</div>}
          {state.err && <div className="alert err" role="alert">{state.err}</div>}
          <button className="btn btn-primary btn-lg" disabled={state.busy}>{state.busy ? <Spinner /> : null} Send message</button>
          <p className="tiny muted" style={{ margin: 0 }}>We use your details only to reply. See our <Link to="/privacy">Privacy Policy</Link>.</p>
        </form>
      </div>
    </main>
  );
}

export function NotFound() {
  return <main id="main" className="section"><div className="narrow center"><h1>Page not found</h1><p className="muted">The page you're looking for doesn't exist.</p><Link className="btn btn-primary" to="/">Go home</Link></div></main>;
}

export { Icon };
