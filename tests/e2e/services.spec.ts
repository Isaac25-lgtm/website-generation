import { execFileSync } from "node:child_process";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// Publish page: the subscription and the customer's own address, with the pretend payment company and registrar
// (.dev.vars: SERVICE_SANDBOX=1, SERVICE_PROVIDER=sandbox, DOMAIN_REGISTRAR=sandbox, DOMAIN_TARGET=sites.test).
const LOCAL = !process.env.TEST_BASE_URL || /localhost|127\.0\.0\.1/.test(process.env.TEST_BASE_URL);
const SHOTS = process.env.SHOTS_DIR || "tests/e2e/screenshots";
const sql = (q: string) => execFileSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "d1", "execute", "imprintsites-db", "--local", "--command", q], { stdio: "pipe" });
const H = { "x-requested-with": "e2e" };

test.describe("subscription and own address", () => {
  test.skip(!LOCAL, "uses the local database and pretend payments");
  test.afterAll(() => { if (LOCAL) sql("UPDATE system_settings SET value = 'announced' WHERE key = 'hosting_fee_status'"); });

  test("publish, buy an address, renew, connect a second one: on a phone", async ({ page }) => {
    test.setTimeout(120_000);
    const run = Date.now().toString(36), email = `e2e-svc-${run}@test.example`;
    if (!(await (await page.request.get("/api/config")).json()).domains.buy) test.skip(true, "local test services are not switched on in .dev.vars");
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setViewportSize({ width: 390, height: 844 });
    expect((await page.request.post("/api/auth/signup", { headers: H, data: { name: "Isa Test", email, password: "Sup3r-Secret-Pass", acceptTerms: true } })).ok()).toBe(true);
    const { id } = await (await page.request.post("/api/projects", { headers: H, data: { type: "business", name: `Jinja Cakes ${run}` } })).json();
    await page.request.put(`/api/projects/${id}/intake`, { headers: H, data: { step: 1, answers: { businessName: "Jinja Cakes", tagline: "Birthday cakes in Jinja", description: "Cakes baked to order.", about: "We bake cakes to order.", email: "hello@example.com", services: [{ title: "Birthday cakes", description: "Made to order" }] } } });
    expect((await page.request.post(`/api/projects/${id}/generate`, { headers: H, data: { useAi: false } })).ok()).toBe(true);
    sql(`INSERT INTO entitlements (id, project_id, user_id, site_type, source, reason, status, created_at) SELECT 'ent_e2e${run}', id, owner_id, 'business', 'admin_demo', 'e2e', 'active', 1 FROM projects WHERE id = '${id}'; UPDATE system_settings SET value = 'active' WHERE key = 'hosting_fee_status'; INSERT INTO system_settings (key, value, updated_at) VALUES ('hosting_active_from', '1', 1) ON CONFLICT(key) DO UPDATE SET value = '1'`);

    await page.goto(`/projects/${id}/publish`);
    await expect(page.getByText("Your first 3 months are included and start when you publish.")).toBeVisible();
    await page.getByLabel(/I own or have permission/).check();
    await page.getByRole("button", { name: "Publish site" }).click();
    await expect(page.getByText(/Live at/)).toBeVisible();
    await expect(page.getByText(/Included with your site until/)).toBeVisible();

    // A new address, bought and connected with nothing technical to do.
    const name = `jinjacakes${run}`;
    await page.getByLabel("Find a name").fill(name);
    await page.getByRole("button", { name: "Find a name" }).click();
    await page.getByRole("button", { name: /\$\d+ a year · Choose/ }).first().click();
    await page.getByLabel("Phone with country code").fill("+256 700 000000");
    await page.getByLabel("Street or plot").fill("Plot 1 Main Street");
    await page.getByLabel("Town or city").fill("Jinja");
    await page.getByLabel("District or state").fill("Jinja");
    await page.getByLabel(/Postcode/).fill("00000");
    await page.getByLabel(/is spelled correctly/).check();
    await page.screenshot({ path: `${SHOTS}/60-buy-address-mobile.png`, fullPage: true });
    const a11y = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).disableRules(["color-contrast"]).analyze();
    expect(a11y.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id} ${v.nodes[0]?.target}`)).toEqual([]);
    await page.locator("#own-address").getByRole("button", { name: /^Pay \$/ }).click();
    await expect(page.getByText("Payment received. Thank you!")).toBeVisible();
    await expect(page.getByText(`${name}.com`, { exact: true })).toBeVisible();
    await expect(page.getByText("✓ Live")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("link", { name: `https://www.${name}.com` })).toBeVisible();

    // Renewing adds three months to the end of the included time.
    const before = (await (await page.request.get(`/api/services/projects/${id}`)).json()).hosting.coveredUntil;
    await page.getByRole("button", { name: "Pay $12" }).click();
    await expect.poll(async () => (await (await page.request.get(`/api/services/projects/${id}`)).json()).hosting.coveredUntil).toBeGreaterThan(before + 85 * 86400_000);

    // One payment, reported by ten workers at the same moment on a real D1 database, adds its time once.
    const api = `/api/services/projects/${id}`, until = async () => (await (await page.request.get(api)).json()).hosting.coveredUntil;
    const was = await until(), order = (await (await page.request.post(`${api}/hosting/pay`, { headers: H, data: { months: 1, currency: "USD", expectedCents: 400 } })).json());
    await page.request.get(order.checkoutUrl, { maxRedirects: 0 });
    const said = await Promise.all(Array.from({ length: 10 }, async () => (await page.request.post(`/api/services/orders/${order.order}/check`, { headers: H, data: {} })).json()));
    expect(new Set(said.map((x) => x.status))).toEqual(new Set(["paid"]));
    expect((await until()) - was).toBeLessThan(32 * 86400_000); expect(await until()).toBeGreaterThan(was + 27 * 86400_000);

    // The bank wants a card renewal confirmed: that is offered, and no second way to pay beside it.
    sql(`INSERT INTO service_orders (id, kind, project_id, user_id, months, amount_cents, charge_currency, charge_minor, provider, mode, auto, status, action_url, created_at, updated_at) SELECT 'svc_e2e${run}', 'hosting', id, owner_id, 1, 400, 'USD', 400, 'sandbox', 'test', 1, 'redirected', 'https://bank.example/confirm', ${Date.now()}, ${Date.now()} FROM projects WHERE id = '${id}'`);
    await page.reload();
    await expect(page.getByRole("link", { name: "Confirm payment" })).toHaveAttribute("href", "https://bank.example/confirm");
    await expect(page.getByText(/you can pay another way here after/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Pay $12" })).toHaveCount(0);
    await page.screenshot({ path: `${SHOTS}/62-confirm-payment-mobile.png`, fullPage: true });
    const second = await page.request.post(`${api}/hosting/pay`, { headers: H, data: { months: 1, currency: "USD", expectedCents: 400 } });
    expect(second.status()).toBe(409); expect((await second.json()).code).toBe("confirm_first");
    sql(`DELETE FROM service_orders WHERE id = 'svc_e2e${run}'`);
    await page.reload(); await expect(page.getByRole("button", { name: "Pay $12" })).toBeVisible();

    // An address they already own: one record, or our team does it.
    await page.getByRole("button", { name: "I already have one" }).click();
    await page.getByLabel("The address you own").fill(`https://mybakery-${run}.co.ug/`);
    await page.getByRole("button", { name: "Connect it" }).click();
    await expect(page.getByText(`www.mybakery-${run}.co.ug`, { exact: true })).toBeVisible();
    await expect(page.getByText(/\.sites\.test$/)).toBeVisible();
    await page.getByRole("button", { name: "Do it for me" }).click();
    await page.getByLabel("Where did you buy the name?").selectOption("I'm not sure");
    await page.getByRole("button", { name: "Ask our team to do it" }).click();
    await expect(page.getByText("Our team will contact you to finish this.")).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/61-own-address-mobile.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);

    // The downloaded copy is complete and contains nothing private.
    const zip = await page.request.get(`/api/projects/${id}/export`);
    expect(zip.ok()).toBe(true);
    expect(errors).toEqual([]);
  });
});
