// Draws the picture shown on every template's gallery card (public/thumbs/<id>.webp), and the still image a
// 3D template shows until its scene is running (public/scenes/<id>.webp). Run it after changing a template:
//   node scripts/build-thumbs.mjs            all templates
//   node scripts/build-thumbs.mjs "^b3d-"    only those whose id matches
// Needs Chrome (through Playwright). Nothing is sent anywhere: the pages are rendered and served on this computer.
import { build } from "esbuild";
import { chromium } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { extname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const only = new RegExp(process.argv[2] || "."), pageHeight = Number(process.env.PAGE_HEIGHT || 0), pagesDir = process.env.PAGES_DIR;
const bundle = resolve(`.wrangler/thumbs-render-${process.pid}.mjs`);
mkdirSync(".wrangler", { recursive: true }); mkdirSync("public/thumbs", { recursive: true });
await build({
  stdin: { resolveDir: resolve("."), contents: 'export { generateSiteDoc } from "./src/shared/generate"; export { renderSite } from "./src/shared/render"; export { TEMPLATES } from "./src/shared/templates"; export { PERSONAS, demoProductViews } from "./src/shared/demo";' },
  bundle: true, format: "esm", platform: "node", outfile: bundle, logLevel: "error",
});
const { generateSiteDoc, renderSite, TEMPLATES, PERSONAS, demoProductViews } = await import(pathToFileURL(bundle).href);
const list = TEMPLATES.filter((t) => only.test(t.id));
const html = new Map(list.map((t) => {
  const doc = generateSiteDoc(t.type, t.id, PERSONAS[t.id].answers, { starters: false }), is3d = t.id.includes("3d-");
  const store = t.type === "ecommerce" ? demoProductViews(PERSONAS[t.id], doc.store.currency) : { products: [], collections: [] };
  const out = renderSite(doc, t, { mode: "template", basePath: "", projectId: "p", apiBase: "", assetUrl: (i) => i, platformName: "ImprintSites", platformUrl: "https://example.test", nonce: "", staticMode: true, sceneLive: is3d, store }, "/").html;
  return [t.id, out.replace("</head>", "<style>.ribbon,.h3d-pause{display:none!important}.rv{opacity:1!important;transform:none!important}</style></head>")];
}));
const types = { ".js": "text/javascript", ".webp": "image/webp", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg" };
const server = http.createServer((q, r) => {
  const path = decodeURIComponent(q.url.split("?")[0]), page = html.get(path.slice(3));
  if (path.startsWith("/t/") && page) { r.setHeader("content-type", "text/html; charset=utf-8"); return r.end(page); }
  const file = `public${path}`;
  if (path.includes("..") || path === "/" || !existsSync(file)) { r.statusCode = 404; return r.end(); }
  r.setHeader("content-type", types[extname(file)] || "application/octet-stream"); r.end(readFileSync(file));
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: "chrome", args: ["--use-angle=d3d11", "--ignore-gpu-blocklist"] });
const failed = [];
const worker = async (queue, wait) => {
  let page, tool, n = 0;
  const save = async (buf, w, h, q, file) => {
    const b64 = await tool.evaluate(async ([src, w, h, q]) => { const i = new Image(); i.src = src; await i.decode(); const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(i, 0, 0, w, h); return c.toDataURL("image/webp", q).split(",")[1]; }, [`data:image/png;base64,${buf.toString("base64")}`, w, h, q]);
    writeFileSync(file, Buffer.from(b64, "base64"));
  };
  while (queue.length) {
    const t = queue.shift();
    try {
      // A new tab now and then keeps memory low on small computers.
      if (n++ % 20 === 0) { await page?.close(); await tool?.close(); page = await browser.newPage({ viewport: { width: 1280, height: 880 } }); tool = await browser.newPage(); }
      await page.goto(`${origin}/t/${t.id}`, { waitUntil: "load", timeout: 20000 });
      await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(wait);
      const stage = page.locator(".h3d-stage");
      if (await page.locator(".h3d.is-live").count()) {
        const tag = await page.addStyleTag({ content: ".h3d-copy,.site-header{visibility:hidden}.h3d-full::after,.h3d-full .h3d-stage::after{display:none!important}" });
        const box = await stage.boundingBox(); await save(await stage.screenshot(), Math.round(box.width * Math.min(1, 1200 / box.width)), Math.round(box.height * Math.min(1, 1200 / box.width)), 0.8, `public/scenes/${t.id}.webp`);
        await tag.evaluate((el) => el.remove());
      } else if (t.id.includes("3d-")) failed.push(`${t.id}: the 3D scene did not start`);
      await save(await page.screenshot(), 960, 660, 0.8, `public/thumbs/${t.id}.webp`);
      if (pagesDir) {
        await page.setViewportSize({ width: 1280, height: pageHeight || 2600 });
        await page.evaluate(() => document.querySelectorAll("img[loading=lazy]").forEach((i) => { i.loading = "eager"; })); await page.waitForTimeout(500);
        writeFileSync(`${pagesDir}/${t.id}.jpg`, await page.screenshot({ type: "jpeg", quality: 80 })); await page.setViewportSize({ width: 1280, height: 880 });
      }
    } catch (e) { failed.push(`${t.id}: ${e.message.split("\n")[0]}`); n = 0; }
  }
};
const flat = list.filter((t) => !t.id.includes("3d-")), live = list.filter((t) => t.id.includes("3d-"));
await Promise.all([worker(flat, 350), worker(flat, 350)]);
await worker(live, 6500);
await browser.close(); server.close(); rmSync(bundle, { force: true });
console.log(`${list.length - failed.length} of ${list.length} templates drawn`); for (const f of failed) console.log(`  ${f}`);
process.exitCode = failed.length ? 1 : 0;
