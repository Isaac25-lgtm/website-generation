import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { reviewSite, type SiteNote } from "../../shared/quality";
import type { SiteDoc } from "../../shared/schema";
import { api } from "../lib";

/** What a careful designer would mention before publishing. Advice only: it never blocks or changes the site. */
export function SiteNotes({ doc, projectId, onOpen, title = "Worth improving" }: { doc: SiteDoc; projectId: string; onOpen?: (n: SiteNote) => void; title?: string }) {
  const notes = useMemo(() => reviewSite(doc), [doc]);
  const shop = doc.type === "ecommerce";
  // Products live outside the page document, so an empty shop is only visible by asking.
  const [emptyShop, setEmptyShop] = useState(false);
  useEffect(() => {
    if (!shop) return;
    let on = true;
    api<{ products: { status: string }[] }>(`/api/projects/${projectId}/products`).then((r) => { if (on) setEmptyShop(!r.products.some((p) => p.status === "active")); }).catch(() => { /* say nothing rather than guess */ });
    return () => { on = false; };
  }, [shop, projectId]);
  const total = notes.length + (emptyShop ? 1 : 0);
  if (!total) return <p className="small muted" style={{ margin: 0 }}>✓ No generic wording, unproven claims or broken buttons found.</p>;
  return (
    <details className="site-notes" open={total <= 3}>
      <summary className="small"><b>{title}</b> <span className="badge amber">{total}</span></summary>
      <ul className="small">
        {emptyShop && <li>Your shop has nothing on sale yet. <Link to={`/projects/${projectId}/store`}>Add a product</Link></li>}
        {notes.map((n, i) => <li key={i}>{n.message}{onOpen && n.pageId && <> <button type="button" className="link" onClick={() => onOpen(n)}>Take me there</button></>}</li>)}
      </ul>
    </details>
  );
}
