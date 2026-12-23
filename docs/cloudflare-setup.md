# Cloudflare setup & owner actions

The current deployment works without any of these steps. Each one switches on a feature that's waiting on the owner. Run commands from `motion-imprints-website-builder/`.

## 1. Upgrade to Workers Paid ($5/month)
Dashboard → Workers & Pages → Plans. No code change is needed; the app is already sized for Paid limits: 30 s CPU, 1,000 D1 queries per request and 10 GB databases.

## 2. Make yourself admin
1. Sign up on the live site with your email.
2. Run: `node scripts/make-admin.mjs you@yourdomain.com`. It prints a one-time setup code; sign in, open Admin, enter the code and connect an authenticator app. Run it again if the phone is lost.

Alternatively, once Google sign-in is set up, run `npx wrangler secret put ADMIN_EMAILS` (a comma-separated list). A Google-verified email in that list becomes admin automatically.

## 3. Enable R2 (media storage)
1. Dashboard → R2 → complete the R2 subscription. It's free up to 10 GB.
2. `npx wrangler r2 bucket create imprintsites-media`
3. Uncomment the `r2_buckets` block in `wrangler.jsonc`, then run `npm run deploy`.

New uploads then go to R2, and existing D1-stored files keep working. The per-project quota rises from 60 MB to 300 MB.

## 4. Google sign-in
1. Google Cloud Console → APIs & Services → Credentials → *Create OAuth client ID* (Web application).
2. Authorised redirect URI: `https://imprintsites.omodingisaac123.workers.dev/api/auth/google/callback`
3. Configure the OAuth consent screen with app name *ImprintSites AI* and links to `/privacy` and `/terms`.
4. Set the secrets: `npx wrangler secret put GOOGLE_CLIENT_ID`, then `npx wrangler secret put GOOGLE_CLIENT_SECRET`.

The "Continue with Google" buttons activate automatically.

## 5. Dodo Payments
See `docs/dodo-integration.md`.

## 6. Email (required before charging the subscription)
Verify a sending domain with Resend, then set the secrets `RESEND_API_KEY` and `EMAIL_FROM` (for example `ImprintSites AI <noreply@motionimprints.tech>`). This enables password-reset emails and lead and order alerts.

## 7. Operator details for legal pages
Admin → Settings: set the operator display name, the status note (for example the individual's name while company registration is in progress), and a monitored support email. Review `/terms`, `/privacy` and `/refunds` before enabling live payments.

## 8. Nicer URL (optional)
The workers.dev address uses the account's subdomain (`omodingisaac123`). You can rename it under Workers → Subdomain, which affects every Worker on the account, or attach a custom domain such as `sites.motionimprints.tech` as a Worker route. If you do, set `PUBLIC_BASE_URL` and update the Google and Dodo URLs.

## 9. Subscription payments (Flutterwave)
1. Get the account approved, in writing, for a website-builder subscription with hosting included and for domain registration fees.
2. In **test mode** first: `npx wrangler secret put SERVICE_PROVIDER` (value `flutterwave`), then `FLUTTERWAVE_SECRET_KEY` and `FLUTTERWAVE_WEBHOOK_HASH`.
3. In Flutterwave, set the webhook URL to `https://imprintsites.omodingisaac123.workers.dev/api/webhooks/flutterwave` with the same secret hash.
4. Pay, fail, refund and auto-renew one test order each, and check Admin → Services.
5. Optional: set `ugx_per_usd` in Admin → Settings to offer shillings, which mobile money needs.
6. Set up email (section 6), then set `hosting_fee_status` to `active` in Admin → Settings.

## 10. Customers' own domains
See `docs/domain-publishing.md`.

## 11. Backups
`npm run backup` downloads the production database into `backups/` (never committed; it holds personal data), restores it into memory and compares every table. Run it before each migration.
