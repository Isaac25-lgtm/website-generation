import { test, expect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { measurePage, outlineOf, revealPage } from "../../src/shared/outline";
import { totp } from "../../src/worker/lib/admin-step";

// The journeys added on 23 Dec 2026: an example screenshot from the home page, choosing the first action, comparing a
// suggestion before keeping it, gallery goals, the administrator's second step, and every template's phone first screen.
const SHOTS = process.env.SHOTS_DIR || "tests/e2e/screenshots";
const run = Date.now().toString(36);
const LOCAL = /localhost|127\.0\.0\.1/.test(process.env.TEST_BASE_URL || "localhost");

// The whole suite makes more accounts than one network may create in an hour. Only this computer's counter is cleared.
test.beforeAll(() => {
  if (LOCAL) execFileSync("npx", ["wrangler", "d1", "execute", "imprintsites-db", "--local", "--command", process.platform === "win32" ? `"DELETE FROM rate_limits WHERE key LIKE 'signup:%'"` : "DELETE FROM rate_limits WHERE key LIKE 'signup:%'"], { shell: process.platform === "win32", stdio: "ignore" });
});

async function join(page: Page, name: string, next = "/dashboard") {
  const email = `${name}-${run}@test.example`;
  await page.goto(`/signup?next=${encodeURIComponent(next)}`);
  await fillSignup(page, email);
  return email;
}
async function fillSignup(page: Page, email: string) {
  await page.getByLabel("Your name").fill("E2E Studio");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("Sup3r-Secret-Pass");
  await page.getByLabel(/I agree to the/).check();
  await page.getByRole("button", { name: "Create account" }).click();
}
const theme = (page: Page) => page.frameLocator('iframe[title="Site preview"]').locator("body").evaluate((b) => getComputedStyle(b).backgroundColor);

test("a screenshot chosen on the home page reaches the Style step, privately, and the site says what is sold", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Describe your website").fill("I sell birthday cakes in Jinja.");
  await page.getByRole("group", { name: "Website type" }).getByRole("button", { name: /Online store/ }).click();
  await page.getByRole("button", { name: /Add a website you love/ }).click();
  await page.getByLabel("Screenshot of a website you love").setInputFiles("public/showcase/store-shop.webp");
  await expect(page.getByText("Screenshot added")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/50-home-screenshot.png` });
  await page.getByRole("button", { name: "Start building" }).first().click();
  await expect(page).toHaveURL(/\/signup/);
  await fillSignup(page, `cakes-${run}@test.example`);
  await expect(page).toHaveURL(/\/dashboard\/new\?from=prompt/);
  await expect(page.getByText("Screenshot added")).toBeVisible();
  await page.getByRole("button", { name: "Fonts" }).click();
  await page.getByRole("button", { name: "Colours" }).click();
  await page.getByLabel("Store name").fill("Nakato Bakes");
  await expect(page.getByText(/^Available\./)).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: `${SHOTS}/51-new-site-example.png`, fullPage: true });
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/setup$/, { timeout: 30_000 });
  const id = page.url().match(/prj_[a-z0-9]+/)![0];

  // One question decides the main button, and says plainly what it still needs.
  await expect(page.getByLabel("Short description")).toHaveValue("I sell birthday cakes in Jinja.");
  await page.getByLabel(/What should a visitor do first/).selectOption("whatsapp");
  const need = page.getByText(/That button needs a WhatsApp number/);
  await expect(need).toBeVisible();
  // It appears right under the question, not at the end of the step where nobody would connect the two.
  const [question, note] = [await page.getByLabel(/What should a visitor do first/).boundingBox(), await need.boundingBox()];
  expect(note!.y - (question!.y + question!.height)).toBeLessThan(90);
  await page.getByLabel(/What should a visitor do first/).selectOption("quote");
  await expect(page.getByText(/That button needs/)).toHaveCount(0);
  await expect(page.getByText("All changes saved")).toBeVisible({ timeout: 10_000 });

  await page.locator(".wizard-steps button").filter({ hasText: /Style|Look|Design/ }).first().click();
  const shot = page.getByAltText(/Your example/);
  await expect(shot).toBeVisible();
  await expect(page.getByRole("button", { name: "✓ Fonts" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Use this style for my site" }).click();
  await page.screenshot({ path: `${SHOTS}/52-style-step.png`, fullPage: true });
  // Someone who isn't signed in can't open the picture.
  const stranger = await (await page.context().browser()!.newContext()).request.get(new URL((await shot.getAttribute("src"))!, page.url()).toString());
  expect(stranger.status()).toBe(404);

  await page.getByRole("button", { name: /Review & generate/ }).click();
  await page.getByLabel(/I confirm that I own/).check();
  await page.getByRole("button", { name: /Generate my website/ }).click();
  await expect(page).toHaveURL(/\/editor$/, { timeout: 30_000 });
  const site = page.frameLocator('iframe[title="Site preview"]');
  await expect(site.getByRole("heading", { level: 1 })).toHaveText("Birthday cakes in Jinja");
  await expect(site.getByRole("link", { name: "Ask about an order" }).first()).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/53-cakes-editor.png` });
  await page.goto(`/preview/${id}/contact`);
  await expect(page.getByRole("heading", { name: "Tell us about your cake" })).toBeVisible();
  await expect(page.getByText(/the date you need it, how many people it should serve and the flavour/)).toBeVisible();
});

test("the editor never says Saved before the newest change is, and never loses it", async ({ page }) => {
  test.setTimeout(LOCAL ? 150_000 : 300_000);
  await join(page, "saving", "/dashboard/new?type=business");
  await page.getByLabel("Business name").fill("Nile Repairs");
  await expect(page.getByText(/^Available\./)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel(/Short description/).fill("We repair phones in Kampala.");
  await page.getByRole("button", { name: /Review & generate/ }).click();
  await page.getByLabel(/I confirm that I own/).check();
  await page.getByRole("button", { name: /Generate my website/ }).click();
  await expect(page).toHaveURL(/\/editor$/, { timeout: 30_000 });
  const id = page.url().split("/").at(-2)!, state = page.locator('aside [aria-live="polite"]').first();
  const stored = async () => (await (await page.request.get(`/api/projects/${id}`)).json()).doc.brand.name;
  await page.getByRole("button", { name: "Site settings & contact" }).click();
  const name = page.getByLabel("Site / business name");
  await expect(state).toHaveText("Saved", { timeout: 60_000 });

  // How the next saves go: held until told, stalled for good, saved with the answer lost, or never arriving.
  let mode = "ok", sent = 0, busy = 0, most = 0, go: () => void = () => undefined;
  await page.route("**/draft", async (route) => {
    sent++; most = Math.max(most, ++busy);
    try {
      const m = mode; if (m === "hold") await new Promise<void>((ok) => { go = ok; });
      if (m === "offline") return await route.abort();
      if (m === "stall") return await new Promise<void>(() => undefined);
      const r = await route.fetch(); if (m === "deaf") return await route.abort();
      await route.fulfill({ response: r });
    } finally { busy--; }
  });

  // An edit made while a save is on its way: not "Saved" until its own save lands, and one save at a time.
  mode = "hold"; await name.fill("One"); await expect.poll(() => sent).toBe(1);
  await name.fill("Two"); await page.waitForTimeout(1500); expect(sent).toBe(1);
  go(); await expect.poll(() => sent).toBe(2); await expect(state).not.toHaveText("Saved"); expect(await stored()).toBe("One");
  mode = "ok"; go(); await expect(state).toHaveText("Saved", { timeout: 60_000 }); expect(await stored()).toBe("Two"); expect(most).toBe(1);

  // The save arrived but its answer didn't: the next one is not mistaken for another person's change.
  mode = "deaf"; await name.fill("Three"); await expect(state).toContainText("Save failed"); expect(await stored()).toBe("Three");
  await name.fill("Four"); mode = "ok"; await expect(state).toHaveText("Saved", { timeout: 60_000 }); expect(await stored()).toBe("Four");

  // No connection: it says so, leaving asks first, and it is saved by itself when the connection returns.
  mode = "offline"; await name.fill("Five"); await expect(state).toContainText("Save failed");
  await page.getByRole("link", { name: "Publish" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Stay" }).click(); await expect(page).toHaveURL(/\/editor$/);
  mode = "ok"; await expect(state).toHaveText("Saved", { timeout: 60_000 }); expect(await stored()).toBe("Five");

  // A stalled connection, which never answers and never fails, doesn't hold up later saves for ever.
  mode = "stall"; let was = sent; await name.fill("Stalled"); await expect.poll(() => sent).toBe(was + 1);
  mode = "ok"; await name.fill("Moving"); await expect(state).toHaveText("Saved", { timeout: 60_000 }); expect(await stored()).toBe("Moving");

  // Straight to Publish after typing: the page opens once the change is saved.
  mode = "hold"; const n = sent; await name.fill("Six"); await page.getByRole("link", { name: "Publish" }).click();
  await expect.poll(() => sent).toBe(n + 1); await expect(page).toHaveURL(/\/editor$/);
  mode = "ok"; go(); await expect(page).toHaveURL(/\/publish$/); expect(await stored()).toBe("Six");
});

test("a suggested design is compared first: discard changes nothing, keep applies it, undo returns", async ({ page }) => {
  await join(page, "compare", "/dashboard/new?type=business");
  await page.getByLabel("Business name").fill("Nile Repairs");
  await expect(page.getByText(/^Available\./)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel(/Short description/).fill("We repair phones in Kampala.");
  await page.getByRole("button", { name: /Review & generate/ }).click();
  await page.getByLabel(/I confirm that I own/).check();
  await page.getByRole("button", { name: /Generate my website/ }).click();
  await expect(page).toHaveURL(/\/editor$/, { timeout: 30_000 });
  await expect(page.frameLocator('iframe[title="Site preview"]').getByRole("heading", { level: 1 })).toHaveText("We repair phones in Kampala");
  const light = await theme(page);

  const ask = async () => { await page.getByLabel("Describe a design change").fill("dark mode"); await page.getByRole("button", { name: "Show me" }).click(); };
  const compare = page.getByRole("region", { name: "Compare the suggestion with your site" });
  await ask();
  await expect(compare).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => theme(page)).not.toBe(light);
  await compare.getByRole("button", { name: "Before" }).click();
  await expect.poll(() => theme(page)).toBe(light);
  await page.screenshot({ path: `${SHOTS}/54-compare-before.png` });
  await compare.getByRole("button", { name: "Discard" }).click();
  await expect(compare).toHaveCount(0);
  await page.reload();
  await expect.poll(() => theme(page), { timeout: 15_000 }).toBe(light);

  await ask();
  await expect(compare).toBeVisible({ timeout: 30_000 });
  await compare.getByRole("button", { name: "Keep this" }).click();
  await expect(compare).toHaveCount(0);
  await expect.poll(() => theme(page)).not.toBe(light);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => theme(page), { timeout: 15_000 }).toBe(light);
  await page.getByRole("button", { name: "Redo" }).click();
  await expect.poll(() => theme(page), { timeout: 15_000 }).not.toBe(light);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => theme(page), { timeout: 15_000 }).toBe(light);

  // Ordinary edits made quickly one after the other undo one step at a time.
  await page.getByRole("button", { name: "Site settings & contact" }).click();
  const name = page.getByLabel("Site / business name");
  await name.fill("Nile Repairs A"); await name.fill("Nile Repairs AB"); await name.fill("Nile Repairs ABC");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(name).toHaveValue("Nile Repairs AB");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(name).toHaveValue("Nile Repairs A");
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(name).toHaveValue("Nile Repairs AB");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible({ timeout: 10_000 });

  // Phone size: the comparison is usable without a mouse or a wide screen.
  await page.setViewportSize({ width: 390, height: 844 });
  await ask();
  await expect(compare.getByRole("button", { name: "Keep this" })).toBeVisible({ timeout: 30_000 });
  await compare.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/55-compare-phone.png` });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
});

test("gallery: filter by goal, and the Back button returns to the same place", async ({ page }) => {
  await join(page, "gallery", "/templates");
  await expect(page.locator(".tpl-card").first()).toBeVisible();
  const goals = page.getByRole("group", { name: "Filter by what your site should do" });
  await goals.getByRole("button", { name: "Get bookings" }).click();
  await page.getByRole("button", { name: /See more templates/ }).click();
  const shown = await page.locator(".tpl-card").count();
  expect(shown).toBeGreaterThan(12);
  await page.locator(".tpl-card").nth(14).scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  const y = await page.evaluate(() => window.scrollY);
  expect(y).toBeGreaterThan(800);
  await page.locator(".tpl-card").nth(14).getByRole("link", { name: "Use template" }).click();
  await expect(page).toHaveURL(/\/dashboard\/new/);
  await page.goBack();
  await expect(page.locator(".tpl-card")).toHaveCount(shown);
  await expect(goals.getByRole("button", { name: "Get bookings" })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - y)).toBeLessThan(120);
  // A fresh visit starts from the beginning.
  await page.goto("/pricing");
  await page.getByRole("link", { name: "Templates" }).first().click();
  await expect(goals.getByRole("button", { name: "Any goal" })).toHaveAttribute("aria-pressed", "true");
});

test("an administrator needs the phone code, set up with a one-time code from the make-admin script", async ({ page }) => {
  test.skip(!LOCAL || !existsSync("scripts/make-admin.mjs"), "changes the local database only");
  const email = await join(page, "boss");
  await expect(page).toHaveURL(/\/dashboard/);
  const out = execFileSync(process.execPath, ["scripts/make-admin.mjs", email, "--local"], { encoding: "utf8" });
  const setupCode = out.match(/[A-Z2-9]{4}(?:-[A-Z2-9]{4}){3}/)![0];
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Protect your admin account" })).toBeVisible();
  await page.getByLabel("One-time setup code").fill(setupCode);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByAltText("QR code for your authenticator app")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/56-admin-setup.png` });
  const secret = (await page.locator("code").innerText()).trim();
  await page.getByLabel("Code", { exact: true }).fill(await totp(secret, Math.floor(Date.now() / 30_000)));
  await page.getByRole("button", { name: "Open admin" }).click();
  await expect(page.getByRole("heading", { name: "Admin" })).toBeVisible();
  await expect(page.getByText(/AI spending, 20\d\d-\d\d/)).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/57-admin-overview.png` });
});

test("every template on a phone: the offer and the main button are on the first screen, and nothing runs off the side", async ({ browser }) => {
  test.setTimeout(480_000);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const first = await context.newPage();
  await join(first, "phones");
  await expect(first).toHaveURL(/\/dashboard/);
  const { templates } = await (await context.request.get("/api/templates")).json() as { templates: { id: string }[] };
  const queue = templates.map((t) => t.id), problems: string[] = [];
  const work = async () => {
    const page = await context.newPage();
    await page.route(/fonts\.(googleapis|gstatic)\.com|google\.com\/maps/, (r) => r.abort());
    for (let id = queue.shift(); id; id = queue.shift()) {
      await page.goto(`/api/templates/${id}/preview/?static=1`, { waitUntil: "load" }); // pictures change the height
      const r = await page.evaluate(() => {
        const box = (el: Element | null | undefined) => el?.getBoundingClientRect();
        const hero = document.querySelector("main section.hero"), h1 = document.querySelector("h1"), btn = hero?.querySelector(".btn-primary");
        return { h1: box(h1)?.top ?? null, words: h1?.textContent?.trim().length ?? 0, btn: box(btn)?.bottom ?? null, wide: document.documentElement.scrollWidth };
      });
      if (r.wide > 391) problems.push(`${id}: ${r.wide}px wide`);
      if (r.h1 === null || r.h1 > 844 || !r.words) problems.push(`${id}: heading at ${r.h1}`);
      if (r.btn === null || r.btn > 844) problems.push(`${id}: main button ends at ${r.btn}`);
    }
    await page.close();
  };
  await Promise.all([work(), work()]);
  await context.close();
  expect(problems).toEqual([]);
});

test("an example website's layout is read in a real browser, and none of its words come with it", async ({ page }) => {
  const card = (t: string) => `<div style="flex:1;padding:20px;min-height:90px"><h3>${t}</h3>Secret wording about ${t}</div>`;
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.setContent(`<body style="margin:0;background:#fff;font:16px Arial"><header style="height:80px;text-align:center"><a href="#"><img alt="" width="60" height="30" style="display:block;margin:0 auto" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></a><a href="#">One</a> <a href="#">Two</a> <a href="#">Three</a></header>
    <main><section style="height:700px;background:url(data:image/gif;base64,R0lGODlhAQABAAAAACw=) #345;display:grid;place-items:center"><h1 style="text-align:center">Secret headline</h1></section>
    <section style="padding:120px 40px"><h2>What clients say</h2><blockquote>Secret praise from somebody</blockquote></section>
    <section style="padding:120px 40px"><h2>Services</h2><div style="display:flex">${card("Alpha")}${card("Beta")}${card("Gamma")}</div></section>
    <section style="padding:120px 40px"><h2>Write to us</h2><form><input type="text"><input type="email"><textarea></textarea><button style="border-radius:14px;padding:12px 30px;background:#123;border:0">Send it</button></form></section></main><footer style="height:200px">Secret footer</footer></body>`);
  await page.evaluate("globalThis.__name = globalThis.__name || ((f) => f)");
  await page.evaluate(revealPage);
  const measured = await page.evaluate(measurePage);
  expect(JSON.stringify(measured)).not.toMatch(/secret|alpha|praise|write to us/i);
  expect(measured.radius).toBe(14);
  const outline = outlineOf(measured, "business")!;
  expect(outline).toMatchObject({ header: "centered", hero: { picture: "behind", centered: true }, density: "airy" });
  expect(outline.sections.map((x) => x.kind)).toEqual(["testimonials", "services", "contact"]);
  expect(outline.sections[1].columns).toBe(3);
});

test("a new shop with no photos and no products still looks finished, and says what is only an example", async ({ page }) => {
  await join(page, "starter", "/dashboard/new?type=ecommerce");
  await page.getByLabel("Store name").fill("Nile Cakes");
  await expect(page.getByText(/^Available\./)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel(/Short description/).fill("I sell birthday cakes in Jinja.");
  await page.getByRole("button", { name: /Review & generate/ }).click();
  await page.getByLabel(/I confirm that I own/).check();
  await page.getByRole("button", { name: /Generate my website/ }).click();
  await expect(page).toHaveURL(/\/editor$/, { timeout: 30_000 });
  const site = page.frameLocator('iframe[title="Site preview"]');
  const photo = site.locator(".hero img").first();
  await expect(photo).toHaveAttribute("src", /\/stock\/food-/, { timeout: 15_000 });
  expect(await photo.evaluate((x: HTMLImageElement) => x.decode().then(() => x.naturalWidth))).toBeGreaterThan(600);
  await expect(site.getByText("Example", { exact: true })).toHaveCount(3);
  await expect(page.getByText("Your shop has nothing on sale yet.")).toBeVisible();
  await expect(page.getByText(/using our starter photos/)).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/58-new-shop-starter-photos.png` });
  // Swap it for another starter photo, or take it away.
  await page.getByRole("button", { name: "Hero banner" }).click();
  await page.getByText("This is a free starter photo. See others").click();
  await page.getByRole("button", { name: /Use this photo: A stack of chocolate chip cookies/ }).click();
  await expect(photo).toHaveAttribute("src", /food-cookies/, { timeout: 15_000 });
  await page.getByRole("button", { name: "Remove", exact: true }).first().click();
  await expect(photo).not.toHaveAttribute("src", /stock/, { timeout: 15_000 });
});

test("a website you love can be typed the way people say it, without https", async ({ page }) => {
  await join(page, "typed", "/dashboard/new?type=business&start=inspiration");
  await page.getByLabel("Link to a website you love").fill("www.example.com");
  await page.getByLabel("Business name").fill("Typed Link Test");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(page).toHaveURL(/\/projects\/prj_\w+\/setup/);
});

test("wording is polished the way the customer describes it, and shown before and after", async ({ page }) => {
  await join(page, "polish", "/dashboard/new?type=business");
  await page.getByLabel("Business name").fill("Nile Repairs");
  await expect(page.getByText(/^Available\./)).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByLabel(/Short description/).fill("We repair phones and laptops in Kampala. Bring your device to our shop on Kampala Road and we tell you the price before we start.");
  await page.getByRole("button", { name: /Review & generate/ }).click();
  // The same box is offered while setting up, once AI wording is chosen.
  await page.getByLabel(/Polish my wording with AI/).check();
  await expect(page.getByLabel("How should it read? (optional)")).toBeVisible();
  await page.getByLabel(/Polish my wording with AI/).uncheck();
  await page.getByLabel(/I confirm that I own/).check();
  await page.getByRole("button", { name: /Generate my website/ }).click();
  await expect(page).toHaveURL(/\/editor$/, { timeout: 30_000 });
  await page.getByLabel("Describe how the wording should read (optional)").fill("Friendlier and shorter, and say we open on Sundays");
  await page.getByRole("button", { name: "Polish wording" }).click();
  const compare = page.getByRole("region", { name: "Compare the suggestion with your site" });
  await expect(compare).toBeVisible({ timeout: 40_000 });
  await expect(page.frameLocator('iframe[title="Site preview"]').locator("main")).toContainText(/Sunday/, { timeout: 15_000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${SHOTS}/59-polish-wording.png` });
  await compare.getByRole("button", { name: "Keep this" }).click();
  await expect(compare).toHaveCount(0);
});
