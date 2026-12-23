import { LIKES } from "../../shared/taste";
import { api, compressImage, sampleColors } from "../lib";

// Shared by the home page, "New site" and the setup wizard: an example website, as a link or a picture.

/** "What do you like about it?" Only what is ticked is taken from the example. */
export function LikesPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return (
    <fieldset className="likes">
      <legend className="small">What do you like about it? <span className="muted">(tick any; leave empty for everything)</span></legend>
      <div className="likes-row">
        {LIKES.map((l) => { const on = value.includes(l.key); return <button key={l.key} type="button" aria-pressed={on} title={`We'll take ${l.hint}`} onClick={() => onChange(on ? value.filter((x) => x !== l.key) : [...value, l.key])}>{on ? "✓ " : ""}{l.label}</button>; })}
      </div>
    </fieldset>
  );
}

export interface Shot { dataUrl: string; colors: string[] }
const KEY = "is_shot";
const LIFE = 6 * 3600_000;

/** Read a picture the visitor chose. It stays in their own browser tab until they create a site. */
export async function readShot(file: File): Promise<Shot> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error("Choose a PNG, JPG or WebP picture.");
  const colors = await sampleColors(file).catch(() => { throw new Error("That picture couldn't be opened. Try another one."); });
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1200 / bmp.width, 1800 / bmp.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bmp.width * scale)); canvas.height = Math.max(1, Math.round(bmp.height * scale));
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return { dataUrl: canvas.toDataURL("image/jpeg", 0.82), colors };
}
export function keepShot(shot: Shot | null): void {
  try { if (shot) sessionStorage.setItem(KEY, JSON.stringify({ ...shot, at: Date.now() })); else sessionStorage.removeItem(KEY); } catch { /* storage full or off: the visitor can add it again later */ }
}
export function keptShot(): Shot | null {
  try { const s = JSON.parse(sessionStorage.getItem(KEY) || "null"); return s && Date.now() - (s.at || 0) < LIFE && typeof s.dataUrl === "string" && s.dataUrl.startsWith("data:image/jpeg;base64,") ? s : null; } catch { return null; }
}

/** Upload an example picture (always private) and read its style. */
export async function analyseShot(projectId: string, file: File, opts: { colors?: string[]; notes?: string; likes?: string[] }): Promise<{ brief: any; url: string }> {
  const colors = opts.colors ?? (await sampleColors(file));
  const fd = new FormData(); fd.append("file", await compressImage(file), file.name); fd.append("purpose", "inspiration");
  const up = await api(`/api/projects/${projectId}/assets`, { form: fd });
  const r = await api(`/api/projects/${projectId}/inspiration/screenshot`, { body: { colors, notes: opts.notes ?? "", likes: opts.likes ?? [], assetId: up.asset.id } });
  return { brief: r.brief, url: up.asset.url };
}

export function shotFile(shot: Shot): File {
  const bin = atob(shot.dataUrl.split(",")[1]), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], "example.jpg", { type: "image/jpeg" });
}
