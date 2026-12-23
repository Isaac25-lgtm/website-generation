import { HOSTING_DEFAULTS, hostingNotice } from "../shared/pricing";
import { parseMoney, parsePrice } from "../shared/util";
import { createContext, useRef, useCallback, useContext, useEffect, useState, type ReactNode, type RefObject } from "react";

// ── API client ──
export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public data?: any) { super(message); }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; form?: FormData; signal?: AbortSignal } = {}): Promise<T> {
  const headers: Record<string, string> = { "x-requested-with": "imprintsites-app" };
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(opts.body); }
  let res: Response;
  try {
    res = await fetch(path, { method: opts.method ?? (body ? "POST" : "GET"), headers, body, credentials: "same-origin", signal: opts.signal });
  } catch {
    throw new ApiError(0, "Network error. Check your connection and try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error || `Request failed (${res.status})`, data.code, data);
  return data as T;
}

// ── Template list ──
// Kept while the page is open, so coming back to the gallery is instant. A weak connection gets a few tries,
// each with a time limit, instead of an empty gallery.
export interface TemplateList<T = any> { templates: T[]; categories?: { key: string; label: string }[]; signedIn: boolean }
let templateList: TemplateList | null = null;
export const keptTemplates = (): TemplateList | null => templateList;
export async function loadTemplates(waits = [600, 1500, 3000]): Promise<TemplateList> {
  for (let n = 0; ; n++) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 9000);
    try { return (templateList = await api<TemplateList>("/api/templates", { signal: stop.signal })); }
    catch (e) {
      const passing = e instanceof ApiError && (e.status === 0 || e.status >= 500);
      if (!passing || n >= waits.length) throw e;
    } finally { clearTimeout(timer); }
    await new Promise((ok) => setTimeout(ok, waits[n]));
  }
}

// ── Auth + config ──
export interface Me { id: string; email: string; name: string; isAdmin: boolean; adminUnlocked: boolean; emailVerified: boolean; hasPassword: boolean; google: boolean }
export interface Config {
  appName: string;
  prices: { type: string; name: string; priceCents: number }[];
  payments: { configured: boolean; mode: string };
  ai: { available: boolean; perProjectLimit: number };
  google: { enabled: boolean };
  browserRun: { bound: boolean };
  email: { configured: boolean };
  storage: string;
  hosting: { status: string; amount: string; amounts?: Partial<Record<"personal" | "business" | "ecommerce", string>>; currency: string; interval: string };
  domains?: { connect: boolean; buy: boolean };
  operator: { name: string; note: string; supportEmail: string };
  demos: { slug: string; type: string; url: string }[];
}

/**
 * Keyboard behaviour shared by every dialog: focus moves inside on open, Tab and Shift+Tab cycle within it,
 * Escape closes it, and focus returns to the element that opened it.
 */
export function useFocusTrap(box: RefObject<HTMLElement | null>, onEscape: () => void, initial?: string) {
  const esc = useRef(onEscape);
  esc.current = onEscape;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const focusables = () => Array.from(box.current?.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])') ?? []);
    const start = initial === "box" ? box.current : (initial && box.current?.querySelector<HTMLElement>(initial)) || focusables()[0] || box.current;
    start?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); esc.current(); return; }
      if (e.key !== "Tab" || !box.current) return;
      const list = focusables();
      if (!list.length) { e.preventDefault(); box.current.focus(); return; }
      const at = list.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey && at <= 0) { e.preventDefault(); list[list.length - 1].focus(); }
      else if (!e.shiftKey && (at === -1 || at === list.length - 1)) { e.preventDefault(); list[0].focus(); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => { document.removeEventListener("keydown", onKey, true); if (prev && document.contains(prev)) prev.focus(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Options for the in-app dialog that replaces the browser's prompt()/confirm(). */
export interface AskOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string | null;
  danger?: boolean;
  input?: { label: string; placeholder?: string; required?: boolean; initial?: string; readOnly?: boolean; multiline?: boolean };
}
interface AppCtx {
  me: Me | null; loading: boolean; config: Config | null; refresh: () => Promise<void>; toast: (msg: string, kind?: "ok" | "err") => void;
  /** Resolves to the typed text ("" when there is no input) when confirmed, or null when cancelled. */
  ask: (opts: AskOptions) => Promise<string | null>;
}
const Ctx = createContext<AppCtx>(null as unknown as AppCtx);
export const useApp = () => useContext(Ctx);

export function AppProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<Config | null>(null);
  const [toasts, setToasts] = useState<{ id: number; msg: string; kind: string }[]>([]);
  const [dialog, setDialog] = useState<{ opts: AskOptions; resolve: (v: string | null) => void } | null>(null);
  const ask = useCallback((opts: AskOptions) => new Promise<string | null>((resolve) => setDialog({ opts, resolve })), []);
  const refresh = useCallback(async () => {
    try { const r = await api<{ user: Me | null }>("/api/auth/me"); setMe(r.user); } catch { setMe(null); }
    setLoading(false);
  }, []);
  useEffect(() => { refresh(); api<Config>("/api/config").then(setConfig).catch(() => {}); }, [refresh]);
  const toast = useCallback((msg: string, kind: "ok" | "err" = "ok") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, msg, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);
  return (
    <Ctx.Provider value={{ me, loading, config, refresh, toast, ask }}>
      {children}
      {dialog && <AskDialog opts={dialog.opts} onDone={(v) => { dialog.resolve(v); setDialog(null); }} />}
      <div className="toasts" role="status" aria-live="polite">{toasts.map((t) => <div key={t.id} className={`toast ${t.kind === "err" ? "err" : ""}`}>{t.msg}</div>)}</div>
    </Ctx.Provider>
  );
}

export const usd = (cents: number) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;

type SiteKind = "personal" | "business" | "ecommerce";

/**
 * Hosting & maintenance price as configured by the admin, per site type (approved: $3 personal, $4 business,
 * $5 online store). `label` is the price for `type` (business when omitted); `range` spans all types, e.g. "$3–$5".
 */
export function hostingPrice(config: Config | null, type?: string): { label: string; range: string; byType: Record<SiteKind, string>; amount: string; interval: string; notice: string } {
  const h = config?.hosting;
  const cur = h?.currency || "USD";
  const interval = h?.interval || "month";
  const amounts: Record<SiteKind, string> = { ...HOSTING_DEFAULTS };
  for (const k of Object.keys(amounts) as SiteKind[]) { const v = h?.amounts?.[k]; if (v) amounts[k] = v; }
  const fmt = (a: string) => (cur === "USD" ? `$${a}` : `${cur} ${a}`);
  const kind: SiteKind = type === "personal" || type === "ecommerce" ? type : "business";
  const nums = Object.values(amounts).map(Number).filter(Number.isFinite);
  const lo = String(Math.min(...nums)), hi = String(Math.max(...nums));
  const range = lo === hi ? fmt(lo) : cur === "USD" ? `$${lo}–$${hi}` : `${cur} ${lo}–${hi}`;
  const byType = { personal: fmt(amounts.personal), business: fmt(amounts.business), ecommerce: fmt(amounts.ecommerce) };
  return { label: fmt(amounts[kind]), range, byType, amount: amounts[kind], interval, notice: hostingNotice(h?.status) };
}

/** One place for the price line, so every page says the same thing. */
export function hostingLine(config: Config | null, type: string): string {
  const h = hostingPrice(config, type);
  return config?.hosting.status === "active" ? `First 3 months included, then ${h.label} / ${h.interval}, hosting included` : `+ ${h.label} / ${h.interval}, hosting included`;
}

export function money(minor: number, currency: string) {
  const zero = ["UGX", "JPY", "KRW", "RWF", "XOF", "XAF", "VND", "BIF", "CLP", "GNF", "PYG"].includes(currency);
  try { return new Intl.NumberFormat("en", { style: "currency", currency, minimumFractionDigits: zero ? 0 : 2, maximumFractionDigits: zero ? 0 : 2 }).format(zero ? minor : minor / 100); }
  catch { return `${currency} ${zero ? minor : (minor / 100).toFixed(2)}`; }
}
export const isZeroDecimal = (c: string) => ["UGX", "JPY", "KRW", "RWF", "XOF", "XAF", "VND", "BIF", "CLP", "GNF", "PYG"].includes(c);
/** Merchant-entered price → minor units, or null when it isn't a valid, unambiguous price (see parsePrice). */
export const toMinor = (major: string | number, c: string): number | null => parseMoney(major, c);
export const priceError = (major: string, c: string): string | null => { const r = parsePrice(major, c); return r.ok ? null : r.error; };
export const toMajor = (minor: number, c: string) => (isZeroDecimal(c) ? String(minor) : (minor / 100).toFixed(2));

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const run = useCallback(async () => {
    setLoading(true); setError(null);
    try { setData(await fn()); } catch (e) { setError((e as Error).message); }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { run(); }, [run]);
  return { data, error, loading, reload: run, setData };
}

export function fmtDate(ms: number | null | undefined) {
  if (!ms) return "—";
  return new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** Downscale images in the browser before upload (max 2000px, ~0.86 quality). PDFs/GIFs pass through. */
export async function compressImage(file: File): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 350_000) return file;
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) return file;
  const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const type = file.type === "image/png" ? "image/webp" : "image/jpeg";
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, type, 0.86));
  return blob && blob.size < file.size ? blob : file;
}

/** Sample dominant colours from an image (used for screenshot-based inspiration). */
export async function sampleColors(file: Blob): Promise<string[]> {
  const bmp = await createImageBitmap(file);
  const c = document.createElement("canvas");
  c.width = 64; c.height = Math.max(1, Math.round((64 * bmp.height) / bmp.width));
  const ctx = c.getContext("2d")!;
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  const buckets = new Map<string, number>();
  for (let i = 0; i < d.length; i += 4) {
    const k = [d[i], d[i + 1], d[i + 2]].map((v) => Math.min(255, Math.round(v / 24) * 24));
    const hex = "#" + k.map((v) => v.toString(16).padStart(2, "0")).join("");
    buckets.set(hex, (buckets.get(hex) ?? 0) + 1);
  }
  return [...buckets.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map((x) => x[0]);
}

/** Accessible in-app dialog (focus moves in, Escape cancels, Enter confirms). */
function AskDialog({ opts, onDone }: { opts: AskOptions; onDone: (v: string | null) => void }) {
  const [value, setValue] = useState(opts.input?.initial ?? "");
  const box = useRef<HTMLDivElement>(null);
  const settled = useRef(false);
  // Resolve exactly once, however many times Enter, a button or Escape fires.
  const finish = (v: string | null) => { if (settled.current) return; settled.current = true; onDone(v); };
  useFocusTrap(box, () => finish(null), "input,textarea,button.btn-primary,button.btn-danger");
  const blocked = !!opts.input?.required && !value.trim();
  const submit = (e?: { preventDefault: () => void }) => { e?.preventDefault(); if (!blocked) finish(opts.input ? value.trim() : ""); };
  const field = opts.input;
  return (
    <div className="modal-back" onMouseDown={(e) => { if (e.target === e.currentTarget) finish(null); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={opts.title} ref={box} tabIndex={-1} style={{ width: "min(100%, 520px)" }}>
        <div className="modal-head"><h2 style={{ fontSize: "1.15rem", margin: 0 }}>{opts.title}</h2><button className="btn btn-ghost btn-sm" onClick={() => finish(null)} aria-label="Close">✕</button></div>
        <form className="modal-body stack" onSubmit={submit}>
          {opts.message && <p style={{ margin: 0 }}>{opts.message}</p>}
          {field && (
            <label className="field"><span>{field.label}</span>
              {field.multiline
                ? <textarea rows={3} value={value} placeholder={field.placeholder} readOnly={field.readOnly} onChange={(e) => setValue(e.target.value)} />
                : <input value={value} placeholder={field.placeholder} readOnly={field.readOnly} onFocus={(e) => field.readOnly && e.currentTarget.select()} onChange={(e) => setValue(e.target.value)} />}
            </label>
          )}
          <div className="row" style={{ justifyContent: "flex-end" }}>
            {opts.cancelLabel !== null && <button type="button" className="btn" onClick={() => finish(null)}>{opts.cancelLabel || "Cancel"}</button>}
            <button type="submit" className={`btn ${opts.danger ? "btn-danger" : "btn-primary"}`} disabled={blocked}>{opts.confirmLabel || "OK"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ── Dark mode (a soft evening palette, not black). Off by default; the visitor's choice is remembered. ── */
export type ThemeName = "light" | "dark";
const THEME_KEY = "is_theme";
export function readTheme(): ThemeName {
  try { return localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light"; } catch { return "light"; }
}
export function applyTheme(t: ThemeName) {
  const root = document.documentElement;
  if (t === "dark") root.dataset.theme = "dark"; else delete root.dataset.theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t === "dark" ? "#1c1f27" : "#ffffff");
}
export function useTheme(): [ThemeName, () => void] {
  const [t, setT] = useState<ThemeName>(readTheme);
  useEffect(() => {
    const sync = () => setT(readTheme());
    window.addEventListener("is-theme", sync);
    window.addEventListener("storage", sync);
    return () => { window.removeEventListener("is-theme", sync); window.removeEventListener("storage", sync); };
  }, []);
  useEffect(() => applyTheme(t), [t]);
  const toggle = () => {
    const next: ThemeName = readTheme() === "dark" ? "light" : "dark";
    try { localStorage.setItem(THEME_KEY, next); } catch { /* private mode: applies to this page only */ }
    applyTheme(next); setT(next); window.dispatchEvent(new Event("is-theme"));
  };
  return [t, toggle];
}
