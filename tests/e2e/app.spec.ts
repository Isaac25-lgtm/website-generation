import { test, expect, chromium, type Browser, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const SHOTS = process.env.SHOTS_DIR || "tests/e2e/screenshots";
const run = Date.now().toString(36);
const MOBILE = { width: 390, height: 844 };

async function noSeriousA11y(page: Page, label: string) {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).disableRules(["color-contrast"]).analyze();
  const bad = r.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => `${label}: ${v.id} (${v.nodes.length}) ${v.nodes[0]?.target}`)).toEqual([]);
}

function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/favicon|fonts\.g|ERR_BLOCKED|ERR_NAME_NOT_RESOLVED|google\.com\/maps|404 \(Not Found\)/i.test(m.text())) errors.push(m.text()); });
  return errors;
}

test.describe("public marketing site", () => {
  test("homepage desktop: hero prompt, prices, demos, accessibility", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Imagine it. Build it. Launch it.");
    await expect(page.getByLabel("Describe your website")).toBeVisible();
    for (const p of ["$20", "$25", "$100"]) await expect(page.getByText(p).first()).toBeVisible();
    for (const fee of ["+ $3 / month, hosting included", "+ $4 / month, hosting included", "+ $5 / month, hosting included"]) await expect(page.getByText(fee).first()).toBeAttached();
    await expect(page.getByText(/The subscription, with hosting included, is then \$3–\$5 per site per month, depending on the site type/)).toBeAttached();
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${SHOTS}/01-home-desktop.png` });
    await page.screenshot({ path: `${SHOTS}/01b-home-desktop-full.png`, fullPage: true });
    await noSeriousA11y(page, "home");
    expect(errors).toEqual([]);
  });

  test("homepage mobile + prompt leads to sign-up", async ({ page }) => {
    await page.setViewportSize(MOBILE);
    await page.goto("/");
    await page.screenshot({ path: `${SHOTS}/02-home-mobile.png` });
    await page.getByLabel("Describe your website").fill("A bakery in Lisbon with our menu and online orders");
    await page.getByRole("button", { name: /Start building/ }).click();
    await expect(page).toHaveURL(/\/signup\?next=/);
    await expect(page.getByRole("heading", { name: /Create your free account/ })).toBeVisible();
  });

  test("pricing, legal and contact pages", async ({ page }) => {
    await page.goto("/pricing");
    await expect(page.getByText("$20").first()).toBeVisible();
    await expect(page.getByText("$25").first()).toBeVisible();
    await expect(page.getByText("$100").first()).toBeVisible();
    await expect(page.getByRole("heading", { name: /Subscription, hosting included: \$3–\$5 per site per month/ })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/03-pricing.png`, fullPage: true });
    await noSeriousA11y(page, "pricing");
    for (const [path, h] of [["/terms", "Terms of Service"], ["/privacy", "Privacy Policy"], ["/refunds", "Refund & Cancellation Policy"]]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(h);
      if (path === "/terms") await expect(page.getByText(/costs \$3 per month for a personal site, \$4 for a business site and \$5 for an online store/)).toBeVisible();
      await expect(page.locator("main")).not.toContainText(/lorem|TODO|\[company\]/i);
    }
    await page.goto("/contact");
    await page.getByLabel("Your name").fill("E2E Tester");
    await page.getByLabel("Email").fill("e2e@example.com");
    await page.getByLabel("Subject").fill("Testing the form");
    await page.waitForTimeout(2700);
    await page.getByLabel("Message").fill("This is an automated end-to-end test message.");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByText(/message has been received/)).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/04-contact.png` });
  });

  test("template gallery and examples", async ({ page }) => {
    await page.goto("/templates");
    await expect(page.getByText(/unlock when you/)).toBeVisible();
    // Online store: category tabs, Signature first, the best six then "See more".
    await page.getByRole("button", { name: "Online store" }).click();
    await expect(page.getByRole("group", { name: "Filter by shop category" })).toBeVisible();
    await expect(page.locator(".tpl-card")).toHaveCount(12);
    await expect(page.getByText(/Showing 12 of \d+ templates/)).toBeVisible();
    await expect(page.locator(".tpl-card").first().getByText("Signature")).toBeVisible();
    await page.getByRole("button", { name: /^Jewellery/ }).click();
    await expect(page.locator(".tpl-card").first()).toContainText("Turntable"); // 3D templates lead each category
    await page.getByRole("button", { name: "All shops" }).click();
    await page.getByRole("button", { name: /See more templates/ }).click();
    await expect(page.locator(".tpl-card")).toHaveCount(24);
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `${SHOTS}/05-templates-public.png` });
    // Examples are shown only on the landing page, as pictures rather than links into the demo sites.
    await page.goto("/examples");
    await expect(page).toHaveURL(/\/(#made)?$/);
    // The landing page shows the templates (owner, 25 Nov 2026): six Signature designs per kind of site, as pictures.
    await expect(page.getByRole("heading", { name: "Our templates" })).toBeVisible();
    // Same cards as the gallery, online stores first (owner, 29 Nov 2026), six at a time.
    const home = page.locator(".templates-home");
    await expect(home.locator(".tpl-card")).toHaveCount(6);
    await expect(home.getByRole("group", { name: "Filter by site type" }).getByRole("button")).toHaveText(["Online store", "Business", "Personal"]);
    await expect(home.getByRole("button", { name: "Online store" })).toHaveAttribute("aria-pressed", "true");
    await expect(home.locator(".tpl-card").first()).toContainText("Sphere"); // 3D shops lead the stores
    await home.getByRole("button", { name: "Personal" }).click();
    await expect(home.locator(".tpl-card").first()).toContainText("Orbit");
    await expect(home.locator(".tpl-card").nth(5)).toContainText("Poem");
    await home.getByRole("button", { name: "Online store" }).click();
    await expect(home.locator(".tpl-card")).toHaveCount(6);
    await expect(home.getByRole("link", { name: /See all \d+ templates/ })).toHaveAttribute("href", "/templates");
    await expect(page.getByRole("link", { name: /examples/i })).toHaveCount(0);
  });
});

test.describe("Ask ImprintSites AI", () => {
  test("pill with the logo on marketing pages, opens a chat panel, answers or says it is not switched on", async ({ page }) => {
    await page.goto("/pricing");
    const pill = page.getByRole("button", { name: "Ask ImprintSites AI" });
    await expect(pill).toBeVisible();
    await expect(pill.locator('img[src="/logo-mark.svg"]')).toHaveCount(1);
    await pill.click();
    const panel = page.getByRole("dialog", { name: "Ask ImprintSites AI" });
    await expect(panel).toBeVisible();
    await panel.getByLabel("Your question").fill("What does a business site cost?");
    await panel.getByRole("button", { name: "Send" }).click();
    await expect(panel.locator(".ast-note, .ast-assistant:not(.ast-typing)").first()).toBeVisible({ timeout: 30_000 });
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await page.goto("/login");
    await expect(page.getByRole("button", { name: "Ask ImprintSites AI" })).toBeVisible();
  });
});

test("admin edits only the selected setting after the registry has initialized", async ({ page }) => {
  await page.route("**/api/auth/me", route => route.fulfill({ json: { user: { id: "admin-test", name: "Admin", isAdmin: true, adminUnlocked: true } } }));
  await page.route("**/api/admin/overview", route => route.fulfill({ json: null }));
  const settings = [
    { key: "template_registry", value: "current" },
    { key: "support_email", value: "admin@example.test" },
    { key: "assistant_daily_token_budget", value: "1500000" },
  ];
  let saved: Record<string, string> | undefined;
  await page.route("**/api/admin/settings", async route => {
    if (route.request().method() === "PUT") {
      saved = route.request().postDataJSON();
      for (const setting of settings) setting.value = saved?.[setting.key] ?? setting.value;
    }
    await route.fulfill({ json: { settings } });
  });
  await page.goto("/admin");
  await page.getByRole("tab", { name: "Settings" }).click();
  const budget = page.getByLabel("Daily help assistant token budget", { exact: false });
  await budget.fill("0");
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect.poll(() => saved).toEqual({ assistant_daily_token_budget: "0" });
  await expect(budget).toHaveValue("0");
  await expect(page.getByLabel("Public support email", { exact: false })).toHaveValue("admin@example.test");
});

test.describe("Ask ImprintSites AI: conversations", () => {
  test("each account gets its own chat, and Clear discards a reply still in flight", async ({ page }) => {
    let delay = 0;
    await page.route("**/api/assistant", async (route) => {
      if (delay) await new Promise((r) => setTimeout(r, delay));
      await route.fulfill({ json: { reply: "Business sites cost USD 25, paid once." } }).catch(() => undefined);
    });
    const signUp = async (n: string) => {
      await page.goto("/signup");
      await page.getByLabel("Your name").fill(`Chat ${n}`);
      await page.getByLabel("Email").fill(`chat-${n}-${Date.now().toString(36)}@test.example`);
      await page.getByLabel("Password").fill("Sup3r-Secret-Pass");
      await page.getByLabel(/I agree to the/).check();
      await page.getByRole("button", { name: "Create account" }).click();
      await expect(page).toHaveURL(/\/dashboard/);
    };
    await signUp("a");
    await page.getByRole("button", { name: "Ask ImprintSites AI" }).click();
    const panel = page.getByRole("dialog", { name: "Ask ImprintSites AI" });
    await expect(panel).toContainText("DeepSeek");
    await panel.getByLabel("Your question").fill("What does a business site cost?");
    await panel.getByRole("button", { name: "Send" }).click();
    await expect(panel.locator(".ast-assistant").first()).toContainText("USD 25");
    // A pending reply is discarded after Clear.
    delay = 1500;
    await panel.getByLabel("Your question").fill("And a store?");
    await panel.getByRole("button", { name: "Send" }).click();
    await panel.getByRole("button", { name: "New chat" }).click();
    await page.waitForTimeout(2200);
    await expect(panel.locator(".ast-msg")).toHaveCount(0);
    await expect(panel.locator(".ast-chip").first()).toBeVisible(); // a fresh chat shows the starter questions again
    delay = 0;
    await panel.getByLabel("Your question").fill("Kept for account A");
    await panel.getByRole("button", { name: "Send" }).click();
    await expect(panel.locator(".ast-assistant")).toHaveCount(1);
    await panel.getByLabel("Your question").fill("An unsent private note");
    // Sign out and in as someone else in the same tab: the chat starts empty.
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.waitForURL("**/");
    await page.getByRole("button", { name: "Ask ImprintSites AI" }).click();
    await expect(page.getByLabel("Your question")).toHaveValue("");
    await signUp("b");
    await page.getByRole("button", { name: "Ask ImprintSites AI" }).click();
    await expect(page.getByRole("dialog", { name: "Ask ImprintSites AI" }).locator(".ast-msg")).toHaveCount(0);
  });
});

test.describe("dark mode", () => {
  test("is off by default, can be switched on from the header or footer, and is remembered", async ({ page }) => {
    await page.goto("/");
    expect(await page.evaluate(() => document.documentElement.dataset.theme ?? "light")).toBe("light");
    const sw = page.getByRole("button", { name: "Dark mode" }).first();
    await expect(sw).toHaveAttribute("aria-pressed", "false");
    await sw.click();
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bg).toBe("rgb(28, 31, 39)"); // soft evening slate, not black
    await page.reload();
    expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");
    await expect(page.getByRole("button", { name: /Dark mode/ }).last()).toHaveAttribute("aria-pressed", "true"); // footer switch agrees
    await noSeriousA11y(page, "home dark");
    await page.getByRole("button", { name: /Dark mode/ }).last().click();
    expect(await page.evaluate(() => document.documentElement.dataset.theme ?? "light")).toBe("light");
  });
});

test.describe("demo sites", () => {
  for (const [slug, label] of [["demo-portfolio", "personal"], ["demo-business", "business"], ["demo-store", "ecommerce"]]) {
    test(`${label} demo renders on desktop and mobile with no serious a11y issues`, async ({ page }) => {
      const errors = trackErrors(page);
      await page.goto(`/s/${slug}/`);
      await expect(page.getByText("Demonstration site")).toBeVisible();
      await page.waitForTimeout(800);
      await page.screenshot({ path: `${SHOTS}/10-demo-${label}-desktop.png`, fullPage: true });
      await noSeriousA11y(page, slug);
      await page.setViewportSize(MOBILE);
      await page.reload();
      await page.waitForTimeout(600);
      await page.screenshot({ path: `${SHOTS}/11-demo-${label}-mobile.png` });
      const menu = page.getByRole("button", { name: "Menu" });
      if (await menu.isVisible()) { await menu.click(); await expect(page.locator("#site-nav")).toHaveClass(/open/); }
      expect(errors).toEqual([]);
    });
  }

  test("demo store: search, variant, cart, checkout, confirmation", async ({ page }) => {
    await page.goto("/s/demo-store/shop");
    await page.getByRole("searchbox", { name: "Search" }).fill("dress");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByText(/products? matching/)).toBeVisible();
    await page.getByRole("link", { name: /Floral wrap dress/ }).click();
    await page.getByLabel("Size").selectOption("M");
    await page.getByLabel("Colour").selectOption("Navy");
    await expect(page.locator("[data-stock]")).toContainText(/stock|left/);
    await page.getByRole("button", { name: "Add to cart" }).click();
    await expect(page.getByText("Added to your cart")).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/12-store-product.png` });
    await page.goto("/s/demo-store/cart");
    await expect(page.getByRole("link", { name: "Floral wrap dress" })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/13-store-cart.png` });
    await page.getByRole("link", { name: "Continue to checkout" }).click();
    await page.getByLabel("Full name").fill("E2E Buyer");
    await page.getByLabel(/^Phone/).fill("+33 1 99 00 12 34");
    await page.getByLabel("Street address").fill("12 Rue de la Paix");
    await page.getByLabel("Town / city").fill("Paris");
    await expect(page.locator("[data-summary]")).toContainText("Total");
    await page.screenshot({ path: `${SHOTS}/14-store-checkout.png`, fullPage: true });
    await page.waitForTimeout(2600);
    await page.getByLabel(/I agree that/).check();
    await page.getByRole("button", { name: "Place order" }).click();
    await expect(page).toHaveURL(/\/order\/ord_/);
    await expect(page.getByText(/Thank you, E2E/)).toBeVisible();
    await expect(page.getByText(/demonstration store/)).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/15-store-order-confirmation.png`, fullPage: true });
  });
});

test.describe("builder flows (signed in)", () => {
  test("sign up, build a personal site with the wizard, edit and preview on devices", async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto("/signup");
    await page.getByLabel("Your name").fill("E2E Person");
    await page.getByLabel("Email").fill(`e2e-${run}@test.example`);
    await page.getByLabel("Password").fill("Sup3r-Secret-Pass");
    await page.getByLabel(/I agree to the/).check();
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await page.screenshot({ path: `${SHOTS}/20-dashboard-empty.png` });

    await page.goto("/templates");
    await expect(page.getByText(/member templates unlock/)).toHaveCount(0);
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `${SHOTS}/21-templates-member.png` });

    await page.goto("/dashboard/new?type=personal");
    await page.getByLabel("Your name").fill("Nia Achieng");
    await expect(page.getByText(/^Available\./)).toBeVisible({ timeout: 10000 });
    // Suggestions use -2 … -6, then a random suffix once those are taken (repeated local runs).
    await expect(page.getByLabel("Web address")).toHaveValue(/^nia-achieng(-[a-z0-9]+)?$/);
    await page.screenshot({ path: `${SHOTS}/21b-new-site-address.png` });
    // A taken address blocks Continue; it is never silently swapped for another one.
    const chosen = await page.getByLabel("Web address").inputValue();
    await page.getByLabel("Web address").fill("demo-store");
    await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled({ timeout: 10000 });
    await page.getByLabel("Web address").fill(chosen);
    await expect(page.getByText(/^Available\./)).toBeVisible({ timeout: 10000 });
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page).toHaveURL(/\/setup$/);
    await page.getByLabel(/Professional title/).fill("UX designer");
    await expect(page.getByText(/Unsaved changes|Saving…|All changes saved/)).toBeVisible();
    await expect(page.getByText("All changes saved")).toBeVisible({ timeout: 10000 });
    await page.getByLabel("Location").fill("Toronto, Canada");
    await page.getByLabel("Your bio").fill("I design calm, useful digital products for health and education teams.");
    await page.screenshot({ path: `${SHOTS}/22-wizard-personal.png` });
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByLabel("Public email").fill("nia@example.com");
    await page.getByRole("button", { name: /Review & generate/ }).click();
    await page.getByLabel(/I confirm that I own/).check();
    await page.screenshot({ path: `${SHOTS}/23-wizard-review.png` });
    await page.getByRole("button", { name: /Generate my website/ }).click();
    await expect(page).toHaveURL(/\/editor$/, { timeout: 30000 });
    const frame = page.frameLocator('iframe[title="Site preview"]');
    // The opening leads with the person's own sentence, and still says who they are and what they do.
    await expect(frame.getByRole("heading", { level: 1 })).toHaveText("I design calm, useful digital products for health and education teams");
    await expect(frame.locator(".hero")).toContainText("Nia Achieng");
    await expect(frame.locator(".hero")).toContainText("UX designer");
    await page.screenshot({ path: `${SHOTS}/24-editor-personal.png` });

    // In-app dialogs keep keyboard focus inside, close on Escape and hand focus back to the button that opened them.
    await page.locator(".sec-row > button").nth(1).click();
    const del = page.getByRole("button", { name: "Delete section" }).first();
    await del.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    for (let k = 0; k < 6; k++) {
      await page.keyboard.press(k % 2 ? "Shift+Tab" : "Tab");
      expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(del).toBeFocused();

    await page.getByLabel("Describe a design change").fill("dark mode with more space");
    await page.getByRole("button", { name: "Show me" }).click();
    const compare = page.getByRole("region", { name: "Compare the suggestion with your site" });
    await expect(compare).toBeVisible({ timeout: 30000 });
    await page.screenshot({ path: `${SHOTS}/24b-editor-compare.png` });
    await compare.getByRole("button", { name: "Keep this" }).click();
    await expect(compare).toHaveCount(0);
    await page.getByRole("button", { name: "Mobile" }).click();
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${SHOTS}/25-editor-mobile-dark.png` });
    await page.getByRole("button", { name: "Undo" }).click();
    await page.getByRole("button", { name: "Tablet" }).click();
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${SHOTS}/26-editor-tablet.png` });

    await page.getByRole("link", { name: /Publish/ }).click();
    await expect(page.getByText(/Online checkout is opening soon|Pay \$20/)).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/27-publish-gate.png` });
    expect(errors).toEqual([]);
  });

  test("business wizard and e-commerce product manager", async ({ page }) => {
    await page.goto("/signup");
    await page.getByLabel("Your name").fill("E2E Biz");
    await page.getByLabel("Email").fill(`e2e-biz-${run}@test.example`);
    await page.getByLabel("Password").fill("Sup3r-Secret-Pass");
    await page.getByLabel(/I agree to the/).check();
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    await page.goto("/dashboard/new?type=business");
    await page.getByLabel("Business name").fill("Kijiji Coffee");
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByLabel("Tagline").fill("Single-origin coffee, roasted in Melbourne");
    await page.getByLabel(/Short description/).fill("A neighbourhood café and roastery.");
    await page.getByRole("button", { name: /Review & generate/ }).click();
    await page.getByLabel(/I confirm that I own/).check();
    await page.getByRole("button", { name: /Generate my website/ }).click();
    await expect(page).toHaveURL(/\/editor$/, { timeout: 30000 });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${SHOTS}/30-editor-business.png` });
    await page.getByRole("button", { name: /Change template/ }).click();
    await page.waitForTimeout(2000);
    await page.screenshot({ path: `${SHOTS}/31-editor-template-switch.png` });
    await page.keyboard.press("Escape");

    await page.goto("/dashboard/new?type=ecommerce");
    await page.getByLabel("Store name").fill("Kijiji Market");
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByRole("button", { name: /Products & categories/ }).click();
    await page.getByRole("button", { name: "+ Add product" }).click();
    await page.getByLabel("Product name").fill("Arabica beans 500g");
    await page.getByRole("textbox", { name: "Price (USD)" }).fill("12.5");
    await page.getByPlaceholder("Size").fill("Grind");
    await page.getByPlaceholder("S, M, L").fill("Whole, Ground");
    await page.screenshot({ path: `${SHOTS}/32-product-editor.png` });
    await page.getByRole("button", { name: "Save product" }).click();
    await expect(page.getByRole("cell", { name: /Arabica beans/ })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/33-products-list.png` });
    await page.getByRole("button", { name: /Checkout & payments/ }).click();
    await page.screenshot({ path: `${SHOTS}/34-store-payments-step.png`, fullPage: true });
  });

  test("every template renders for members", async ({ page }) => {
    test.setTimeout(15 * 60_000); // ~300 templates, one page load each
    await page.goto("/signup");
    await page.getByLabel("Your name").fill("E2E Member");
    await page.getByLabel("Email").fill(`e2e-member-${Date.now().toString(36)}@test.example`);
    await page.getByLabel("Password").fill("Sup3r-Secret-Pass");
    await page.getByLabel(/I agree to the/).check();
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    const r = await page.request.get("/api/templates");
    const list = (await r.json()).templates as { id: string; type: string }[];
    expect(list.length).toBeGreaterThanOrEqual(299);
    // One pass at phone width: every member template loads (not the sign-in gate), has exactly one h1 and fits.
    await page.setViewportSize(MOBILE);
    const problems: string[] = [];
    for (const t of list) {
      const res = await page.goto(`/api/templates/${t.id}/preview/`, { waitUntil: "domcontentloaded" });
      if (res?.status() !== 200) { problems.push(`${t.id}: HTTP ${res?.status()}`); continue; }
      const m = await page.evaluate(() => ({ gate: document.body.innerText.includes("Sign in to unlock"), h1: document.querySelectorAll("h1").length, main: !!document.querySelector("main"), width: document.documentElement.scrollWidth }));
      if (m.gate) problems.push(`${t.id}: sign-in gate`);
      if (m.h1 !== 1) problems.push(`${t.id}: ${m.h1} h1`);
      if (!m.main) problems.push(`${t.id}: no main`);
      if (m.width > MOBILE.width + 1) problems.push(`${t.id}: ${m.width}px wide`);
    }
    expect(problems).toEqual([]);
    for (const id of ["p-kernel", "b-savanna", "e-maison", "e-kiln", "e-synth", "e-printshop", "e-piste"]) {
      await page.goto(`/api/templates/${id}/preview/`);
      await page.screenshot({ path: `${SHOTS}/41-template-${id}-mobile.png` });
    }
  });
});

test.describe("3D hero", () => {
  // Software WebGL in its own browser, so the scene can draw on machines without a GPU (CI, headless)
  // without slowing the rest of the suite.
  let gl: Browser;
  test.beforeAll(async () => { gl = await chromium.launch({ channel: "chrome", args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader"] }); });
  test.afterAll(async () => { await gl?.close(); });
  const BASE = process.env.TEST_BASE_URL || "http://localhost:8788";

  test("a public 3D template starts its scene, hides the poster, and logs no errors", async ({ request }) => {
    const poster = await request.get("/scenes/p3d-orbit.webp");
    expect(poster.status()).toBe(200);
    expect(poster.headers()["content-type"]).toContain("image/webp");
    const script = await request.get("/vendor/scenes3d.js");
    expect(script.status()).toBe(200);
    expect(script.headers()["access-control-allow-origin"]).toBe("*");
    const ctx = await gl.newContext({ baseURL: BASE, viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    await page.goto("/api/templates/p3d-orbit/preview/");
    await expect(page.locator("section.h3d")).toHaveClass(/is-live/, { timeout: 30_000 });
    await expect(page.locator("section.h3d .h3d-poster")).toHaveCSS("opacity", "0");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/50-template-p3d-orbit.png` });
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test("the gallery shows 3D templates first among personal sites and has a 3D filter", async ({ page }) => {
    await page.goto("/templates");
    await page.getByRole("group", { name: "Filter by site type" }).getByRole("button", { name: "Personal" }).click();
    const first = page.locator(".tpl-card").first();
    await expect(first.locator(".badge", { hasText: /^3D$/ })).toBeVisible();
    await page.getByRole("button", { name: "3D", exact: true }).click();
    await expect(page.locator(".tpl-card")).toHaveCount(12); // 16 personal 3D templates, 12 shown before "See more"
    await page.goto("/");
    await page.getByRole("button", { name: "Personal", exact: true }).click();
    await expect(page.locator(".tpl-card", { hasText: "Orbit" })).toBeVisible();
  });

  test("3D gallery cards play the real scene while on screen", async () => {
    const ctx = await gl.newContext({ baseURL: BASE, viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await page.goto("/templates");
    await page.getByRole("group", { name: "Filter by site type" }).getByRole("button", { name: "Personal" }).click();
    const live = page.locator(".tpl-card").first().locator("iframe.thumb-live");
    await expect(live).toHaveAttribute("sandbox", "allow-scripts");
    const frame = page.frameLocator(".tpl-card:first-child iframe.thumb-live");
    await expect(frame.locator("section.h3d")).toHaveClass(/is-live/, { timeout: 30_000 });
    await page.screenshot({ path: `${SHOTS}/51-gallery-live-3d.png` });
    await ctx.close();
  });

  test("the pause button stops the scene, and play resumes it", async () => {
    test.setTimeout(240_000); // software WebGL makes each comparison slow
    const ctx = await gl.newContext({ baseURL: BASE, viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await page.goto("/api/templates/p3d-orbit/preview/");
    const hero = page.locator("section.h3d");
    await expect(hero).toHaveClass(/is-live/, { timeout: 30_000 });
    const btn = hero.getByRole("button", { name: "Pause motion" });
    await expect(btn).toBeVisible();
    // Compare a fixed screen region (an element screenshot would wait for the animation to settle).
    const clip = (await hero.locator("canvas").boundingBox())!;
    const moving = async () => { const a = await page.screenshot({ clip }); await page.waitForTimeout(700); const b = await page.screenshot({ clip }); return !a.equals(b); };
    expect(await moving()).toBe(true);
    await btn.focus(); await page.keyboard.press("Enter");
    await expect(hero.getByRole("button", { name: "Play motion" })).toHaveAttribute("aria-pressed", "true");
    await page.mouse.move(0, 0);
    await page.waitForTimeout(400);
    expect(await moving()).toBe(false);
    await hero.getByRole("button", { name: "Play motion" }).click();
    expect(await moving()).toBe(true);
    await ctx.close();
  });

  test("switching on reduced motion mid-visit stops the scene and hides the pause button", async () => {
    const ctx = await gl.newContext({ baseURL: BASE, viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await page.goto("/api/templates/p3d-orbit/preview/");
    const hero = page.locator("section.h3d");
    await expect(hero).toHaveClass(/is-live/, { timeout: 30_000 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(hero.locator(".h3d-pause")).toBeHidden();
    await page.waitForTimeout(400);
    const clip = (await hero.locator("canvas").boundingBox())!;
    const a = await page.screenshot({ clip }); await page.waitForTimeout(700); const b = await page.screenshot({ clip });
    expect(a.equals(b)).toBe(true);
    await ctx.close();
  });

  test("if the graphics context is lost the poster comes back, and recovery shows the scene again", async () => {
    const ctx = await gl.newContext({ baseURL: BASE, viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await page.goto("/api/templates/p3d-orbit/preview/");
    const hero = page.locator("section.h3d");
    await expect(hero).toHaveClass(/is-live/, { timeout: 30_000 });
    await page.evaluate(() => { const gl = (document.querySelector("canvas.h3d-canvas") as HTMLCanvasElement).getContext("webgl2"); (window as any).__lose = gl!.getExtension("WEBGL_lose_context"); (window as any).__lose.loseContext(); });
    await expect(hero).not.toHaveClass(/is-live/);
    await expect(hero.locator(".h3d-poster")).toHaveCSS("opacity", "1");
    await page.evaluate(() => (window as any).__lose.restoreContext());
    await expect(hero).toHaveClass(/is-live/, { timeout: 15_000 });
    await ctx.close();
  });

  test("a dropped connection never leaves the gallery empty", async ({ page }) => {
    let calls = 0, block = false;
    await page.route("**/api/templates", (r) => (block || ++calls === 1 ? r.abort() : r.continue()));
    await page.goto("/templates");
    await expect(page.locator(".tpl-card").first()).toBeVisible({ timeout: 15_000 }); // the first try failed, the second worked
    block = true;
    await page.getByRole("link", { name: "Pricing" }).first().click();
    await expect(page).toHaveURL(/pricing/);
    await page.goBack();
    await expect(page.locator(".tpl-card").first()).toBeVisible({ timeout: 2000 }); // kept from before, with no connection at all
    await page.reload();
    await expect(page.getByRole("alert")).toContainText("didn't load", { timeout: 20_000 });
    block = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.locator(".tpl-card").first()).toBeVisible({ timeout: 15_000 });
  });

  test("shop owners can filter to 3D stores, alone or with a category", async ({ page }) => {
    await page.goto("/templates");
    await page.getByRole("group", { name: "Filter by site type" }).getByRole("button", { name: "Online store" }).click();
    await page.getByRole("group", { name: "Filter by style" }).getByRole("button", { name: "3D", exact: true }).click();
    await expect(page.locator(".tpl-card")).toHaveCount(6);
    await page.getByRole("button", { name: /^Jewellery/ }).click();
    await expect(page.locator(".tpl-card")).toHaveCount(1);
    await expect(page.locator(".tpl-card").first()).toContainText("Turntable");
    await page.getByRole("button", { name: /^Beauty/ }).click();
    await expect(page.locator(".tpl-card")).toHaveCount(0);
  });

  test("visitors who prefer reduced motion still get the scene, drawn once, and it fits a phone", async () => {
    const ctx = await gl.newContext({ baseURL: BASE, reducedMotion: "reduce", viewport: MOBILE });
    const page = await ctx.newPage();
    await page.goto("/api/templates/p3d-orbit/preview/");
    await expect(page.locator("section.h3d")).toHaveClass(/is-live/, { timeout: 30_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(MOBILE.width + 1);
    await ctx.close();
  });
});
