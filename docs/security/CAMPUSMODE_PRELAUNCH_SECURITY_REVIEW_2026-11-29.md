# CampusMode — pre-launch security review (29 November 2026)

Project: `Wikis-tech/campuslink`, branch `campuslink-ui-v3-experiment`. **Not production release approval.** Scope: static code, SQL read-only, advisory and GitHub/Vercel CI checks. No real card transaction, intrusive penetration scan, DNS modification or production promotion was performed.

## High priority: Paystack billing

- Checkout `app/api/paystack/checkout/route.ts` accepts `planSlug`, not a browser-submitted amount, looks up the plan from `subscription_plans` using a server-side Supabase service client, and records the price in `payments`.
- DB readback: Pro Monthly ₦2,500 / 250,000 kobo, Pro Annual ₦24,000 / 2,400,000 kobo; currency NGN. These prices are authoritatively held in the database.
- **Identified risk:** Paystack API `plan` code overrides the initialize-transaction `amount`. A local DB amount is not enough if a remotely configured Paystack plan has a different price. Added `assertPaystackPlanMatches()` to fetch `GET /plan/:code`, compare plan code/amount/NGN/interval/test environment **before** creating customer or pending subscription. Reconciliation still checks transaction amount/currency/reference.
- **Identified risk:** existing `subscription.create` webhook used to set `active` or insert active subscription without the verified local charge. Hardened so an event never activates an unverified subscription. Provider identifiers may be attached to an existing pending or active checkout, preserving out-of-order events, but status activation remains solely on a verified charge.
- **Identified risk:** `invoice.update` paid notification could reactivate Pro without matching an independent transaction to the server price. Hardened by fetching Paystack Verify and comparing amount/currency/reference/customer/plan where present; if invoice lacks a verifiable reference, it defers rather than grants access. MUST inspect Paystack TEST renewal payloads to ensure the expected reference field is available. Until sandbox renewal passes, recurring billing remains a go-live blocker.
- Live guard now runs for all outgoing Paystack API requests and inbound webhooks, rejecting accidental live-key activity until the explicit `PAYSTACK_ALLOW_LIVE=true` deployment cutover after approval. Never install live keys while this Stage 4 test is incomplete.
- Existing webhook HMAC-SHA512 verification, event fingerprint and server-generated reference and stored amount verification remain intact. Existing Paystack payment rows were not modified.
- **Important:** Subscriber entitlements and Paystack's remote recurring plan prices require a real sandbox test; static checks are not proof of safe renewals.

Official references:
https://paystack.com/docs/api/plan/
https://paystack.com/docs/payments/accept-payments/
https://paystack.com/docs/payments/subscriptions/

## Existing audit/security events

- Super Admin `/control-center/audit` renders `audit_logs` for recent control-plane events; 45 entries at audit time.
- `admin_login_attempts` exists but contained 0 rows. `auth.audit_log_entries` exists but had 0 entries (optional DB Auth audit storage not enabled or not populated). `auth.sessions` contained 18 session records. These are not equivalent to 18 active humans.
- Supabase Auth Audit Logs can be viewed in dashboard; optional Postgres storage may be enabled if capacity and retention allow. Supabase warns that IP is empty for most auth audit event types; session IP is in `auth.sessions.ip`.
- Future Super Admin security timeline should consolidate provider Auth logs, Admin login/MFA attempts, role changes, verification/document actions, checkout/webhook failures, and repeated 401/403. Persist event/time/actor/target/action/outcome/severity/reason and restricted IP/user-agent (minimization, retention, no passwords/OTPs/secret keys). Separate info/warning/high/critical with reason codes and thresholds; IP changes alone are not proof of maliciousness.
- Limit detailed security logs to Super Admin with MFA; School Admin sees only institution-scoped operational activity. Add server-only ingestion, append-only write path, retention, alerts on threshold, and false-positive review.

Official reference: https://supabase.com/docs/guides/auth/audit-logs

## Supabase security baseline

- Security Advisor on 2026-11-29: 26 `authenticated_security_definer_function_executable` warnings, 3 service-only `rls_enabled_no_policy` INFO, leaked-password protection disabled. Do NOT open existing server-only Admin tables just to dismiss INFO.
- Prior checks confirmed 41/41 public application tables with RLS and private Student/Vendor verification Storage bucket. Nonetheless perform signed-in role adversarial tests.
- Do not grant any scanner Supabase service_role, Stripe/Paystack secrets or production Admin credentials.

## StrikeHound / external scanning

- StrikeHound launched in November 2026 (operator Exploit-Forge, launch coverage). Domain-ownership verification by adding a **new** DNS TXT record is a standard control. Screenshot labels both Name and Value with Copy controls; text is too small to verify exact token. Use the exact copied token/host, never guess.
- Manage TXT records at the authoritative DNS host (not necessarily Vercel; if Cloudflare is authoritative: Cloudflare Dashboard > domain > DNS > Records > Add record > TXT > exact relative host/value > TTL Auto > Save). Do not replace website A/CNAME, MX, SPF, DKIM, DMARC, NS, or Google verification records.
- Check public site and email before/after, then click StrikeHound Check verification. Leave the TXT token while needed.
- Authorize **only** the owned CampusMode host and TEST deployment, exclude Paystack domains, third-party services, production Auth brute force and live payments. Run a low-intensity Standard authenticated staged assessment before any Deep mode; coordinate rate limits and real-user effects. Do not grant source code access or production secrets just for black-box assessment. Treat findings as unverified until reproduced safely.

Source context: https://techpoint.africa/brandpress/exploit-forge-launches-strikehound/ ; https://www.startupresearcher.com/news/exploit-forge-launches-strikehound-platform

## Stage 4 human acceptance — separate accounts

1. Guest: no private media or contact number exposure. Invalid Admin and payment routes fail closed.
2. Student: signup OTP/resend, verified vs unverified, home-campus discovery, cross-campus approved Vendor WhatsApp, portfolio, reviews and reports restrictions; data from another school rejected.
3. Vendor: signup/onboarding, Other-service custom description, identity/campus approval, listing ownership, Pro entitlements and billing status, reset password.
4. Admin: Super Admin MFA, global and two different School Admins, AAL1 denies, school A cannot view school B data or RPC, audit history, role changes and recovery.
5. Paystack TEST: remote provider plan monthly/yearly amounts exactly match database, client-injected price ignored, unknown plan rejected, duplicate checkout blocked, success/failure/pending, webhook unsigned rejected, replay idempotency, charge amount mismatch cannot activate Pro, renewal invoice reconciliation, refunds/chargeback and subscription disable.
6. Cross-device: desktop/mobile PWA, offline cache, browser session expiry, accessibility, broken assets, performance and error boundaries.
7. Security: enable leaked-password protection if plan supports it; review all 26 privileged RPC warnings and their authorization checks with authenticated users; avoid stress testing real users.
8. Third-party DAST: verify DNS ownership and coordinate an authorised limited scan; remediate confirmed findings in the V3 Preview; rerun CI and scan before stage sign-off.

## Release gates

**NO-GO** until TEST payments, renewal invoices, logged-in role isolation, private files, password recovery, approved threat-log strategy and scanner findings pass. Maintain `PAYSTACK_ALLOW_LIVE=false`. Never publish this checklist as evidence of a completed penetration test.
