# CampusMode Stage 4: Launch Security Gate (29 November 2026)

**Branch:** campuslink-ui-v3-experiment. **Release decision:** NO-GO for live Paystack until sandbox, role and security acceptance pass.

## Findings verified against connected GitHub, Supabase, Vercel

- Paystack checkout accepts only `planSlug` values `pro-monthly` and `pro-annual`, selects plan row from server-side `subscription_plans` using service-role client and sends `price_kobo` from database, NOT browser price. Data readback: monthly NGN 2,500 / 250,000 kobo; annual NGN 24,000 / 2,400,000 kobo. Both active/public. **Do not treat these as automatically verified against Paystack's own plan configuration until checked in Paystack TEST Dashboard.**
- `lib/billing-reconcile.ts` calls Paystack Verify and checks transaction success, reference, amount, currency, subscription ownership, and plan code before activation/entitlement refresh.
- `app/api/paystack/webhook/route.ts` verifies HMAC-SHA512 and event-fingerprint duplicates; its current `subscription.create` branch only enriches already-active subscriptions and **does not activate without a verified charge**. `invoice.update` paid path can update subscription status and requires separate renewal event/sandbox sequence testing.
- `lib/paystack.ts` blocks live secret keys unless `PAYSTACK_ALLOW_LIVE=true`; Vercel configuration previously read as false. Do not enable live payments before launch gate.
- Release invariants appended to `scripts/phase7f-check.mjs` in commit `76f84a4d045e55f26935b54f268ebaa5703d8db2` to detect loss of trusted server prices and payment reconciliation. Inspect CI on that commit for final PASS.
- Supabase Security Advisor, 29 Nov: 26 `authenticated_security_definer_function_executable` warnings, one leaked-password-protection warning, three policy-free service-role-only tables INFO. These require role-adversarial tests, an Auth security setting check, and NO blind policy grants.
- `admin_login_attempts` exists (hashed email/IP attempt keys, `success`, `attempted_at`), with admin password failure rate-limit thresholds 5 per email/15 min and 25 per IP/15 min, and opportunistic retention approx. 24 h. This is not a durable record of every successful sign-in.
- Existing `audit_logs` has 45 records on inspection and Admin Audit page shows up to 200 recent events. Full Student/Vendor login history, IP anomaly alerts, device sessions, explicit severity taxonomy and consolidated incident triage are **not implemented**.
- No Vercel runtime error clusters reported in the last 24-hour query; this is not proof of absence of vulnerabilities.

## Non-destructive human acceptance matrix

### Authentication and account lifecycle
- New Student and Vendor signup/OTP, resend, sessions, logout, expired and replayed reset links.
- Admin login, TOTP AAL2 MFA, blocked AAL1 Admin access, incorrect codes, session expiration, role removal.
- Check app errors from own two test browser sessions: unauthenticated, verified/unverified accounts; do not use real students' data.

### Authorization and schools
- School A Student cannot read School B private student records or evidence; School Admin A cannot review School B vendors or documents.
- Vendor B cannot edit Vendor A listings, media, portfolios or billing.
- Tested cross-campus WhatsApp contact can be used by *verified* Students only; unrelated/disabled vendors, products and revoked school approvals must reject. Public page must never render the phone directly.
- Repeat direct URL navigation and own-account Server Action attempts; confirm controlled denial and audit.

### Billing — TEST only
- Inspect Paystack dashboard's TEST plans and compare NGN amount, currency, interval, plan_code with database.
- Modify displayed monthly amount in browser DevTools (or submit extra `amount` in own test request). Server checkout must charge database amount. Never manipulate real user payments.
- Unsupported planSlug, unauthenticated actor, Student actor, expired plan, repeated checkout must be rejected.
- Paystack TEST checkout success and decline; verify exact plan, amount in kobo, reference, currency; no Pro entitlement on failure.
- Invalid/missing webhook signature -> 401; replay same signed sandbox event -> no double activation; out-of-order subscription.create and charge.success -> only verified amount activates.
- Test renewal success, renewal failure, cancellation, refunds/reversals, duplicate callback, expired subscription and idempotency; check audit events, entitlements and plan limits.
- Do not expose secret key in browser env / NEXT_PUBLIC, screenshots or client bundle.

### User experience and performance
- Home, register, Student, Vendor, Admin, verification, approved/blocked states; phones and tablets, 320/375/768/desktop, light/dark and keyboard accessibility.
- PWA install, offline, cache invalidation and role switching; permission error UX; email sender/header and correct links.
- Review error clusters and build/typecheck/dependency audit; controlled load only on staging with agreed rate limit.

## StrikeHound target and DNS due diligence

- StrikeHound is a newly launched product from Exploit-Forge; vendor press materials dated Nov 2026 are NOT independent product/penetration-test assurance.
- Vercel DNS readback: `campuslink.name.ng` uses **external HOSTAFRICA DirectAdmin nameservers** `dan1.host-ww.net`, `dan2.host-ww.net`. Add a **TXT ownership challenge** with the DNS zone owner, NOT in Vercel DNS; never edit A/CNAME/MX/SPF/DKIM/NS for scanner verification.
- The StrikeHound screenshot targets `www.campuslink.name.ng` and supplies unique Name and Value; copy those exact values from the provider UI rather than inventing a token. If zone is `campuslink.name.ng`, verify whether the DNS manager expects a relative name (e.g. `_strikehound-challenge.www`) or a full hostname. Check final FQDN before save.
- Do NOT authorize a deep autonomous attack on the production domain without reviewing terms, scope, exclusions, retention, vendor privacy, allowable request volumes and rollback plan. Prefer black-box on a dedicated staging hostname with disposable accounts and Paystack TEST.
- Domain verification is a necessary authorization gate but **not evidence that a product is automatically safe or that the test cannot cause disruption**.

## Planned security-event monitoring (not yet implemented)

1. Create append-only security event capture for authenticated successful/failed logins, MFA, denied authorizations, role changes, admin decisions, file access, payment mismatches, WAF decisions and suspicious rate patterns.
2. Use trusted server events, user and request IDs, timestamp and safe hashed/pseudonymized IP; never log passwords, OTPs, tokens, Paystack secrets or sensitive document content.
3. Super Admin-only security dashboard: **informational**, **review**, **urgent** severity with transparent rules. Colors classify triage priority rather than proving a visitor malicious. Preserve false-positive handling and allowlisting for controlled security testing.
4. Define retention, export, tamper protection, event volume limits and alerts; admin login throttling records expire after ~24 h and are insufficient as long-term incident logs.
5. Require authenticated account role tests and a clear incident-response playbook before release.

## No-go until

- Signed-in Student/Vendor/Admin end-to-end regression, cross-school RLS tests, real TEST-mode Paystack lifecycle, MFA and recovery pass.
- Supabase credential-leak check settings reviewed, privileged SECURITY DEFINER RPCs assessed for misuse, scanner scope approved.
- Production keys and migrations reviewed only after sign-off; Stage 5 domain migration remains separate.
