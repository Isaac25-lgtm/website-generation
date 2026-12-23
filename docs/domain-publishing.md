# Domain publishing

## 1. Free address (live)
Each site is published at `https://imprintsites.omodingisaac123.workers.dev/s/<slug>/`. Slugs are unique and editable, and reserved words are blocked. Unpublish, suspend and rollback are supported.

## 2. Customers' own domains (built 23 Dec 2026, switched off until set up)
Customers aren't expected to know what DNS is.

| Way in | What the customer does | What we do |
|---|---|---|
| **Get a new address** | Search, enter registrant details, pay | Register the name to them, create its zone, attach apex and `www` to the Worker |
| **I already have one** | Add one CNAME record, or press "Do it for me" | Check the record, request the certificate, go live |

- **Proof of ownership:** each site gets its own CNAME value (`dom-<id>.<DOMAIN_TARGET>`), so the record proves both who owns the name and which site it is for. Unproven claims expire after 7 days. Live addresses are checked again: the first bad answer stops visitors being redirected, and three in a row mean it has to be proved again. A DNS outage changes nothing.
- **Registration costs money, so it is requested once.** The step is claimed before the request. If the answer is lost, the name is looked up and never bought again automatically; it shows in Admin → Services as "Needs a person".
- **Serving:** `serveCustomHost` in `src/worker/routes/sites.ts`. A customer's address serves only that site, its public forms and its images: never the builder, sign-in or private APIs. The free address redirects to it.
- **Renewal:** reminders 45, 30, 14, 7 and 1 days before. Cloudflare's registrar API has no renewal call, so after payment a person renews it at the registrar and presses "Renewed" in Admin → Services.

### Switching on "I already have one"
1. Buy ImprintSites' own domain in the same Cloudflare account, and serve the builder on it.
2. Add a proxied wildcard record for the target, such as `*.sites.<domain>`.
3. Turn on Cloudflare for SaaS (custom hostnames) for that zone, with a fallback origin, and add the Worker route `*/*`.
4. Create an API token limited to that zone and account, then set `CF_API_TOKEN`, `CF_ZONE_ID`, `CF_ACCOUNT_ID` and `DOMAIN_TARGET` as Wrangler secrets. Put the builder's extra hostnames in `PLATFORM_HOSTS`.
5. Connect one real domain and check it end to end before telling customers.

### Switching on "Get a new address"
Needs step 1, a subscription payment provider, and `DOMAIN_REGISTRAR=cloudflare`. **Confirm two things first:** that Cloudflare allows registering names for customers this way, and that its registrar API (beta when read in December 2026) works for the account. Otherwise add a reseller in `src/worker/lib/registrar.ts`. Purchases can't be refunded by the registry.

None of the real Cloudflare registrar or custom-hostname calls has been run yet. They are tested against stand-ins only.
