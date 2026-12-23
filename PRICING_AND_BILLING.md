# Pricing & billing

## Locked creation prices (one-time, USD)

| Product | Price | Source of truth |
|---|---:|---|
| Personal / Portfolio | **$20.00** (2000 cents) | `src/shared/pricing.ts` → `PLANS.personal.priceCents` |
| Business | **$25.00** (2500 cents; was $30 until 25 Nov 2026) | `PLANS.business.priceCents` |
| E-commerce | **$100.00** (10000 cents) | `PLANS.ecommerce.priceCents` |

- `PLANS` is frozen. The server never accepts an amount from the client: checkout looks up the price by the project's site type, and unit and integration tests assert these values.
- These fees are **not subscriptions**. Changing them requires the owner's explicit approval and a code change to `pricing.ts`, the `site_types` seed and the Dodo products.

## What the fee buys

Publishing for that website at `/s/<slug>/` on the platform, unlimited manual editing and republishing, version rollback, and export. AI suggestions are capped per site; the default is 20 and it's set in admin under `ai_generations_per_project`.

## Subscription, hosting included: per published site per month (owner-approved 2026-11-21)

| Site type | Monthly subscription, hosting included |
|---|---|
| Personal / portfolio | **USD 3** |
| Business | **USD 4** |
| E-commerce (online store) | **USD 5** |

History: USD 5 flat, reduced to USD 4 flat on 2026-11-20, then set per site type as above on 2026-11-21.

- Stored in `system_settings` as `hosting_fee_amount_personal`, `hosting_fee_amount_business` and `hosting_fee_amount_ecommerce` (migration `0006`). `hosting_fee_amount` remains the business figure for older clients. The UI reads them through `hostingPrice(config, type)` in `src/client/lib.tsx`; the Python config endpoint returns the same `hosting.amounts`.
- This covers hosting at the site's web address over https, backups, security and platform updates, and support. Always state the numbers ($3 / $4 / $5); the owner rejected vague wording such as "flat fee". It is sold as **the ImprintSites subscription, hosting included**.
- It's stored in `system_settings`: `hosting_fee_amount=4`, `hosting_fee_currency=USD`, `hosting_fee_interval=month`, `hosting_fee_status=announced` (migrations `0002`, `0003`). Admins can change these under Admin → Settings, and every page reads them.
- **Terms (owner, 23 Dec 2026):** three calendar months are included from first publication. Then customers renew for 1, 3 or 12 months. After the end there are 14 days' grace, then the site shows a "paused" page; content is kept at least 90 days, and renewing brings it straight back. Constants are in `src/shared/hosting.ts`.
- **Status:** built, switched **off** in production (`hosting_fee_status=announced`). While off, nothing is charged, reminded or paused, and public pages don't mention the three months. Admin refuses `active` until a subscription payment provider and email are configured. Sites already online then get at least 30 days.
- **Automatic renewal** is opt-in, by saved card only, one month at a time, and never before the paid period is over. Attempts are on days 0, 3, 6, 9 and 12. Only one payment, manual or automatic, can be open for a period, and an unanswered charge is never repeated. If the bank asks the customer to confirm, they get the link once. Consent counts only when the payment it was given on succeeds, and covers one card for one site. Any refund switches it off.

## Domains

Each site gets a web address it chooses (`/s/<name>`), checked for availability and set up automatically with https at publish. A customer's own domain is optional and separate. We can register and connect a new name for them (they pay us its cost plus `domain_margin_cents` and the payment fee, rounded up to a dollar), or they connect one they own. Both are built and stay "coming soon" until set up. See `docs/domain-publishing.md`.

## Two payment providers

- **Dodo Payments:** the one-time build fee. Its published policy excludes hosting plans, so it isn't used for the subscription.
- **Flutterwave:** the subscription and domain names, once approved (`src/worker/lib/services/`). Another provider means one new file implementing `ServiceProvider` and one line in `services/index.ts`.
- Orders live in `service_orders`. A notification only triggers a lookup: the payment is read back from the provider, and its currency and amount must match the order exactly. The benefit is given once, in the transaction that marks the order applied. Anything that doesn't fit becomes `review` and shows under Admin → Services.

## Dodo (build fee)

- **Provider:** Dodo Payments, through a provider abstraction in `src/worker/lib/dodo.ts`.
- **Mode:** `PAYMENTS_MODE=test` (`test.dodopayments.com`). Test entitlements (`payment_test`) unlock publishing only while in test mode. In `live` mode only `payment_live` and `admin_demo` count.
- **Flow:**
  1. `POST /api/billing/projects/:id/checkout` creates a `builder_checkout_sessions` row and calls `POST /checkouts` with the product ID and metadata `{checkout_id, project_id, user_id}`.
  2. The customer is redirected to Dodo's checkout.
  3. `POST /api/webhooks/dodo` verifies the Standard Webhooks signature (5-minute tolerance) and stores `webhook-id` for idempotency.
  4. It then **re-fetches the payment** via `GET /payments/{id}` and checks its status, USD currency, an amount at or above the locked price, and that the metadata matches our session and mode.
  5. Only then does it grant an entitlement.
- **Subscription and domain refunds:** refunds made at Flutterwave are read back and take away only the time they paid for. Partial refunds and disputes go to a person in Admin → Services.
- **Build-fee refunds:** `refund.succeeded` revokes the entitlement and unpublishes the site when no other entitlement exists.
- A redirect back to `/projects/:id/publish?checkout=…` **never** unlocks anything by itself; the page only polls status.

## Marketplace segregation

Customer storefront revenue **never** flows through the platform's Dodo account:
- Stores use the seller's own offline methods (COD, pickup, transfer, WhatsApp).
- Future card payments must use each seller's own verified gateway account, recorded in `merchant_payment_connections`, with secrets per seller. Dodo is not used for split payments or marketplace payouts.
