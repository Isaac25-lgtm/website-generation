import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { hostingLine, hostingPrice, useApp, usd } from "../lib";
import { Icon } from "../components/ui";
import { keepShot, readShot, type Shot } from "../components/inspiration";
import { TemplateGallery } from "./Marketing";
import { ownAddressNote, PLANS } from "../../shared/pricing";

// Prices come from the single locked price table, never a copy.
const PLAN_INFO = [
  { type: "personal", label: "Personal", price: PLANS.personal.priceCents },
  { type: "business", label: "Business", price: PLANS.business.priceCents },
  { type: "ecommerce", label: "Online store", price: PLANS.ecommerce.priceCents },
] as const;

// The three kinds of site, each shown with a real CC0 photo and a link to its live demo.
const KINDS = [
  { t: "personal", name: "Personal & portfolio", img: "/stock/photo-camera.webp", alt: "A photographer holding a camera", desc: "Show your work, your story and your CV. Project galleries, a downloadable CV and a contact form, so the right people can find you and get in touch.", shot: "/showcase/portfolio-full.webp", address: "/s/demo-portfolio/" },
  { t: "business", name: "Business", img: "/hero/business-exec-office.webp", alt: "An executive office with floor-to-ceiling windows over the city", desc: "Everything customers look for: your services and prices, photos, opening hours, a map and a WhatsApp button. Enquiries and quote requests land in your dashboard.", shot: "/showcase/business-full.webp", address: "/s/demo-business/" },
  { t: "ecommerce", name: "Online store", img: "/hero/store-bright-boutique.webp", alt: "A bright fashion boutique with clothing rails", desc: "A real shop with products in sizes and colours, live stock levels, a cart and a checkout. Orders arrive in your dashboard, ready to confirm and deliver.", shot: "/showcase/store-full.webp", address: "/s/demo-store/" },
] as const;

// "Our templates" (owner, 25 Nov 2026): the template gallery cards themselves, online stores first (was business first until 29 Nov 2026),
// six per kind of site, with a link to the full gallery. Replaces "Made with ImprintSites".
// Personal picks chosen by the owner (25 Nov 2026); other tabs show the best Signature templates first.
const HOME_PICKS: Record<string, string[]> = {
  personal: ["p3d-orbit", "p-essay", "p3d-loop", "p-tiles", "p3d-tide", "p-poem"],
};

const CheckCircle = <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M7.5 12.3l3 3 6-6.3" /></svg>;

// Real CC0 photographs (see public/hero/CREDITS.txt), each showing a step of building and running a website with us.
// Phones load a portrait crop framed on the subject ("-m"), so the photo is not a blurry sliver of a wide shot.
const SLIDES = [
  { src: "/hero/design.webp", mobile: "/hero/design-m.webp", label: "1 · We design your site", pos: "70% 45%", mpos: "55% 40%" },
  { src: "/hero/devices.webp", mobile: "/hero/devices-m.webp", label: "2 · Looks right on every device", pos: "62% 55%", mpos: "50% 55%" },
  { src: "/hero/customers.webp", mobile: "/hero/customers-m.webp", label: "Customers find you online", pos: "68% 30%", mpos: "50% 25%" },
  { src: "/hero/orders.webp", mobile: "/hero/orders-m.webp", label: "Take orders and deliver", pos: "62% 55%", mpos: "55% 60%" },
];

function HeroSlides() {
  const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(!!reduce);
  const [seen, setSeen] = useState(() => new Set([0, 1]));
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (paused) return;
    timer.current = window.setInterval(() => { if (!document.hidden) setI((x) => (x + 1) % SLIDES.length); }, 6500);
    return () => window.clearInterval(timer.current);
  }, [paused]);
  // Load the shown photo and preload the next one (covers manual jumps via the dots too).
  useEffect(() => { const n = (i + 1) % SLIDES.length; setSeen((s) => (s.has(i) && s.has(n) ? s : new Set([...s, i, n]))); }, [i]);
  return (
    <>
      <div className="hero-slides" aria-hidden="true">
        {SLIDES.map((s, k) => seen.has(k) && (
          <picture key={s.src}>
            <source media="(max-width: 640px)" srcSet={s.mobile} width={1080} height={1920} />
            <img src={s.src} alt="" className={k === i ? "on" : ""} style={{ ["--pos" as string]: s.pos, ["--mpos" as string]: s.mpos }} width={1920} height={1280} decoding="async" {...(k === 0 ? { fetchPriority: "high" as const } : {})} />
          </picture>
        ))}
      </div>
      <div className="photo-hero-shade" aria-hidden="true" />
      <div className="hero-slide-ui">
        <span className="hero-slide-label" aria-live="off">{SLIDES[i].label}</span>
        <div className="hero-dots" role="group" aria-label="Background photos">
          {SLIDES.map((s, k) => <button key={s.src} type="button" aria-label={`Show photo ${k + 1}: ${s.label}`} aria-pressed={k === i} onClick={() => { setI(k); setPaused(true); }} />)}
        </div>
        <button type="button" className="hero-pause" onClick={() => setPaused(!paused)} aria-label={paused ? "Play background slideshow" : "Pause background slideshow"}>
          {paused ? <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M7 4l13 8-13 8z" /></svg> : <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z" /></svg>}
        </button>
      </div>
    </>
  );
}

export function startIntent(type: string, prompt: string, url: string) {
  sessionStorage.setItem("is_intent", JSON.stringify({ type, prompt: prompt.slice(0, 2000), url: url.slice(0, 500), at: Date.now() }));
}

export default function Home() {
  const { me, config } = useApp();
  const nav = useNavigate();
  const [type, setType] = useState<string>("business");
  const [prompt, setPrompt] = useState("");
  // Old /examples links land here; bring the showcase into view.
  useEffect(() => { if (window.location.hash === "#made") setTimeout(() => document.getElementById("made")?.scrollIntoView({ block: "start" }), 50); }, []);
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 640px)").matches);
  useEffect(() => { const m = window.matchMedia("(max-width: 640px)"); const f = () => setNarrow(m.matches); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []);
  const [url, setUrl] = useState("");
  const [showUrl, setShowUrl] = useState(false);
  const [shot, setShot] = useState<Shot | null>(null);
  const [shotErr, setShotErr] = useState("");
  const shotRef = useRef<HTMLInputElement>(null);
  const addShot = async (f?: File) => { if (!f) return; setShotErr(""); try { setShot(await readShot(f)); } catch (e) { setShotErr((e as Error).message); } };

  const next = "/dashboard/new?from=prompt";
  const hp = hostingPrice(config);
  const hosting = hp.range;
  const go = (e?: React.FormEvent) => { e?.preventDefault(); startIntent(type, prompt, url); keepShot(shot); nav(me ? next : `/signup?next=${encodeURIComponent(next)}`); };
  const startPlan = (t: string) => { startIntent(t, "", ""); keepShot(null); nav(me ? `/dashboard/new?type=${t}` : `/signup?next=${encodeURIComponent(`/dashboard/new?type=${t}`)}`); };

  return (
    <main id="main">
      <section className="photo-hero">
        <HeroSlides />
        <div className="container photo-hero-inner">
          <h1>Imagine it. Build it. Launch it.</h1>
          <p className="lede"><span className="lede-long">Describe the website you need for your business, your portfolio or your shop. ImprintSites designs it, puts it on its own web address and keeps it running, and you can change anything without code.</span><span className="lede-short">Describe your business, portfolio or shop. We design it, host it and keep it running. Change anything without code.</span></p>
          <form className="hero-prompt" onSubmit={go} aria-label="Start building your website">
            <label htmlFor="prompt" className="sr-only">Describe your website</label>
            <input id="prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} maxLength={2000} placeholder={narrow ? "e.g. a bakery with online orders" : "Describe your website, e.g. a bakery in Lisbon with our menu and online orders"} />
            <button className="btn btn-primary btn-lg" type="submit">Start building</button>
          </form>
          <div className="hero-types" role="group" aria-label="Website type">
            {PLAN_INFO.map((p) => <button key={p.type} type="button" aria-pressed={type === p.type} onClick={() => setType(p.type)}>{p.label} · {usd(p.price)}</button>)}
            {!showUrl ? <button type="button" className="link hero-reco" onClick={() => setShowUrl(true)}>+ Add a website you love <span className="reco-pill">Recommended</span></button> : (
              <span className="hero-url">
                <span aria-hidden="true" style={{ width: 15, display: "inline-flex" }}>{Icon.link}</span>
                <label htmlFor="insp-url" className="sr-only">Website you love (optional)</label>
                <input id="insp-url" autoFocus value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://a-site-you-love.com" inputMode="url" />
              </span>
            )}
            <input ref={shotRef} type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label="Screenshot of a website you love" onChange={(e) => { addShot(e.target.files?.[0]); e.target.value = ""; }} />
            {!shot ? showUrl && <button type="button" className="link" onClick={() => shotRef.current?.click()}>or upload a screenshot</button> : (
              <span className="hero-shot"><img src={shot.dataUrl} alt="The example you added" /> Screenshot added <button type="button" className="link" onClick={() => setShot(null)}>Remove</button></span>
            )}
          </div>
          {shotErr && <p role="alert" className="hero-shot-err">{shotErr}</p>}
          <ul className="hero-checks">
            <li>{CheckCircle} Free preview before you pay</li>
            <li>{CheckCircle} Build, publish and host it all from your phone</li>
            <li>{CheckCircle} No coding experience required</li>
            <li>{CheckCircle} Your web address set up for you</li>
          </ul>
        </div>
      </section>

      <section className="kind-strip" aria-labelledby="kinds">
        <h2 id="kinds" className="sr-only">What you can build</h2>
        <div className="container kind-grid">
          {KINDS.map((k) => (
            <article key={k.t} className="kind-card" data-kind={k.t}>
              <div className="kind-media">
                <img className="kind-photo" src={k.img} alt={k.alt} width={960} height={640} loading="lazy" decoding="async" />
                <span className="kind-chip">{k.name}</span>
                <span className="kind-browser" aria-hidden="true">
                  <span className="kind-chrome"><i /><i /><i /><span className="kind-url">imprintsites…{k.address}</span></span>
                  <span className="kind-screen"><img src={k.shot} alt="" loading="lazy" decoding="async" /></span>
                </span>
              </div>
              <div className="kind-body">
                <h3>{k.name}</h3>
                <p className="muted">{k.desc}</p>
                <div className="kind-actions"><span className="small muted">{usd(PLAN_INFO.find((x) => x.type === k.t)?.price ?? 0)} one-time build</span><button className="btn btn-sm" onClick={() => startPlan(k.t)} aria-label={`Start ${k.t === "ecommerce" ? "an" : "a"} ${k.name.toLowerCase()} website`}>Start</button></div>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="section" aria-labelledby="how">
        <div className="container">
          <div className="section-head"><span className="eyebrow">How it works</span><h2 id="how">From a description to a live site</h2><p>Five steps, most of them done for you.</p></div>
          <ol className="steps-row">
            {[
              ["Tell us about it", "Answer a few guided questions and add your photos. Everything saves as you go."],
              ["Choose a look", "Pick a template, or share a site you admire as a link or a screenshot. We'll take its style, never its content."],
              ["Preview and adjust", "See the real site on phone, tablet and desktop. Change anything, or just ask for it."],
              ["Pick your web address", "Choose a name like /s/your-business. We set it up automatically with secure https."],
              ["Publish", `Pay the one-time build fee and you're live. The subscription, with hosting included, is then ${hosting} per site per ${hp.interval}, depending on the site type.`],
            ].map(([h, d], k) => (
              <li key={h} className="step"><span className="num">{String(k + 1).padStart(2, "0")}</span><h3>{h}</h3><p className="muted">{d}</p></li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section templates-home" aria-labelledby="made">
        <div className="container">
          <div className="section-head"><span className="eyebrow">Templates</span><h2 id="made">Our templates</h2><p>Complete sites, ready for your content. Online-store, business and personal designs, with the best shown first.</p></div>
          <TemplateGallery initialType="ecommerce" showcase={6} featured={HOME_PICKS} />
        </div>
      </section>

      <section className="section" aria-labelledby="insp">
        <div className="container grid-2" style={{ alignItems: "center", gap: "3rem" }}>
          <div>
            <span className="eyebrow">Inspired by a link</span>
            <h2 id="insp">Love how a website looks? Paste the link.</h2>
            <p className="muted">We read its general style (colours, type, spacing, shapes and layout rhythm) and use that as a starting point for a design that's yours.</p>
            <p className="muted small">We never copy another site's words, images, logos or code. If a site blocks automated visits, you can upload a screenshot instead.</p>
          </div>
          <div className="card">
            <div className="stack-sm">
              <div className="row between"><span style={{ fontWeight: 500 }}>Style brief</span><span className="tiny muted">sample output</span></div>
              <div className="row">{["#101014", "#f4f1ea", "#c2611f", "#2f6b4f", "#8b8b92"].map((c) => <span key={c} style={{ width: 36, height: 36, borderRadius: 8, background: c, border: "1px solid var(--line)" }} />)}</div>
              <div className="small muted">Mood: <span style={{ color: "var(--ink)" }}>warm, editorial</span> · Type: <span style={{ color: "var(--ink)" }}>serif headings</span> · Corners: <span style={{ color: "var(--ink)" }}>soft</span></div>
              <div className="small muted">Closest templates: <span style={{ color: "var(--ink)" }}>Savanna, Folio, Craft & Co</span></div>
            </div>
          </div>
        </div>
      </section>

      <section className="section alt" aria-labelledby="pricing">
        <div className="container">
          <div className="section-head center"><span className="eyebrow">Pricing</span><h2 id="pricing">Simple, honest pricing</h2><p>Build and preview for free. Pay once to publish, then {hp.byType.personal} to {hp.byType.ecommerce} a month keeps your site online and looked after.</p></div>
          <div className="price-grid">
            {Object.values(PLANS).map((p) => (
              <article key={p.type} className={`price-card ${p.type === "business" ? "featured" : ""}`}>
                {p.type === "business" && <span className="price-flag">Most chosen</span>}
                <h3>{p.type === "ecommerce" ? "Online store" : p.type === "personal" ? "Personal & portfolio" : "Business"}</h3>
                <p className="muted small" style={{ minHeight: "2.6em" }}>{p.summary}</p>
                <div className="price-big">{usd(p.priceCents)}<small>one-time build</small></div>
                <div className="price-monthly">{hostingLine(config, p.type)}</div>
                <ul>{p.includes.map((x) => <li key={x}>{x}</li>)}<li>Web address set up for you, with https</li></ul>
                <button className={`btn btn-lg btn-block ${p.type === "business" ? "btn-primary" : "btn-outline"}`} onClick={() => startPlan(p.type)}>Start free preview</button>
              </article>
            ))}
          </div>
          <p className="center muted small" style={{ marginTop: "1.5rem" }}>Prices in US dollars. {hp.notice} <Link to="/pricing">Full pricing details</Link></p>
        </div>
      </section>

      <section className="section" aria-labelledby="faq">
        <div className="narrow">
          <div className="section-head"><h2 id="faq">Common questions</h2></div>
          <div className="faq">
            <details><summary>What does it cost?</summary><p>A one-time build fee when you publish: $20 for a personal site, $25 for a business site or $100 for an online store. After that, a subscription with hosting included is {hp.byType.personal} a month for a personal site, {hp.byType.business} for a business site or {hp.byType.ecommerce} for an online store, covering your web address, secure hosting, backups and platform updates. You'll be asked to agree to the monthly plan before any monthly charge, and you can cancel it at any time.</p></details>
            <details><summary>Can I try it before paying?</summary><p>Yes. Create an account, fill in your details, generate the site and look at it on every screen size for free. You only pay when you decide to publish.</p></details>
            <details><summary>Can I change my site after it's live?</summary><p>Any time. Edit, preview privately, then publish the update. Earlier versions are kept if you want to go back.</p></details>
            <details><summary>How do my customers pay in the shop?</summary><p>Right now: pay on delivery, pay on pickup, bank transfer, or arranging it on WhatsApp. Orders and stock are tracked properly. Card payments need your own payment account and will come as an option; the money always goes to you, not through us.</p></details>
            <details><summary>How does my web address work?</summary><p>You pick a name when you create your site, and we check it's free. When you publish, it's set up automatically with a secure https connection, so there's nothing to configure. {ownAddressNote(config?.domains)}</p></details>
            <details><summary>Does AI write my site?</summary><p>Your site is built from what you tell us. You can ask AI to tidy up the wording, but it doesn't add facts, and you check every suggestion before it goes live.</p></details>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container center">
          <h2>Start with a description</h2>
          <p className="muted" style={{ maxWidth: 520, margin: "0 auto 1.5rem" }}>Build it, look at it on your phone, and publish when you're happy.</p>
          <div className="row" style={{ justifyContent: "center" }}><Link to={me ? "/dashboard/new" : "/signup"} className="btn btn-primary btn-lg">Start building</Link><Link to="/templates" className="btn btn-lg">See the templates</Link></div>
        </div>
      </section>
    </main>
  );
}
