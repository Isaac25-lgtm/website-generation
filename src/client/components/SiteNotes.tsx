import { useMemo } from "react";
import { reviewSite, type SiteNote } from "../../shared/quality";
import type { SiteDoc } from "../../shared/schema";

/** What a careful designer would mention before publishing. Advice only: it never blocks or changes the site. */
export function SiteNotes({ doc, onOpen, title = "Worth improving" }: { doc: SiteDoc; onOpen?: (n: SiteNote) => void; title?: string }) {
  const notes = useMemo(() => reviewSite(doc), [doc]);
  if (!notes.length) return <p className="small muted" style={{ margin: 0 }}>✓ Nothing generic, unproven or unfinished found.</p>;
  return (
    <details className="site-notes" open={notes.length <= 3}>
      <summary className="small"><b>{title}</b> <span className="badge amber">{notes.length}</span></summary>
      <ul className="small">{notes.map((n, i) => <li key={i}>{n.message}{onOpen && n.pageId && <> <button type="button" className="link" onClick={() => onOpen(n)}>Take me there</button></>}</li>)}</ul>
    </details>
  );
}
