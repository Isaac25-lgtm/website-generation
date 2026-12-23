import { useMemo, useState } from "react";
import qrcode from "qrcode-generator";
import { api, useApp, useAsync } from "../lib";
import { LoadingPage, Spinner } from "../components/ui";

/** The second step of administrator sign-in: a code from an authenticator app on the administrator's phone. */
export default function AdminStep() {
  const { refresh } = useApp();
  const { data } = useAsync(() => api("/api/auth/admin-step"), []);
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [setupCode, setSetupCode] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const qr = useMemo(() => { if (!setup) return ""; const q = qrcode(0, "M"); q.addData(setup.uri); q.make(); return q.createDataURL(5, 16); }, [setup]);
  if (!data) return <LoadingPage />;
  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(""); try { await fn(); } catch (e) { setErr((e as Error).message); } setBusy(false); };
  const ready = data.state === "ready" || !!setup;
  return (
    <div className="narrow app-main">
      <div className="card stack" style={{ maxWidth: 520, margin: "0 auto" }}>
        <h1 style={{ fontSize: "1.6rem", margin: 0 }}>{ready ? "Confirm it's you" : "Protect your admin account"}</h1>
        {!ready && (
          <form className="stack" onSubmit={(e) => { e.preventDefault(); run(async () => setSetup(await api("/api/auth/admin-step/setup", { body: { setupCode } }))); }}>
            <p className="muted" style={{ margin: 0 }}>Admin pages need a second step, so a stolen password isn't enough. You'll connect an authenticator app on your phone, such as Google Authenticator or Microsoft Authenticator.</p>
            <label className="field"><span>One-time setup code</span><input value={setupCode} onChange={(e) => setSetupCode(e.target.value)} autoComplete="off" maxLength={60} placeholder="XXXX-XXXX-XXXX-XXXX" /><span className="help">Shown on the computer when the make-admin command is run.</span></label>
            <button className="btn btn-primary" disabled={busy || setupCode.trim().length < 8}>{busy ? <Spinner /> : "Continue"}</button>
          </form>
        )}
        {setup && (
          <div className="stack-sm">
            <p style={{ margin: 0 }}>1. Open your authenticator app, choose “Add”, and scan this:</p>
            <img src={qr} alt="QR code for your authenticator app" width={220} height={220} style={{ background: "#fff", borderRadius: 10, imageRendering: "pixelated" }} />
            <p className="small muted" style={{ margin: 0 }}>On this phone already? <a href={setup.uri}>Open the app directly</a>, or type this key: <code style={{ wordBreak: "break-all" }}>{setup.secret}</code></p>
            <p style={{ margin: 0 }}>2. Type the six-digit code it shows:</p>
          </div>
        )}
        {ready && (
          <form className="stack" onSubmit={(e) => { e.preventDefault(); run(async () => { await api("/api/auth/admin-step/verify", { body: { code } }); await refresh(); }); }}>
            {!setup && <p className="muted" style={{ margin: 0 }}>Enter the six-digit code from your authenticator app. You'll be asked again after 8 hours.</p>}
            <label className="field"><span>Code</span><input value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d\s]/g, ""))} inputMode="numeric" autoComplete="one-time-code" maxLength={7} autoFocus /></label>
            <button className="btn btn-primary" disabled={busy || code.replace(/\s/g, "").length !== 6}>{busy ? <Spinner /> : "Open admin"}</button>
          </form>
        )}
        {err && <div className="alert err" role="alert">{err}</div>}
      </div>
    </div>
  );
}
