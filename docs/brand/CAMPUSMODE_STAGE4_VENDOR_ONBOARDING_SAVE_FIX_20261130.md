# CampusMode Stage 4 — Vendor onboarding profile-save failure (30 November 2026)

## Incident
A signed-in Vendor completed the onboarding form, including private verification evidence, but was redirected to `/onboarding/vendor?error=We%20could%20not%20save%20your%20business%20profile`. The error points specifically to `vendor_profiles` insert/upsert in `app/onboarding/vendor/actions.ts`, after the storage upload.

## Verified root cause
Live Supabase permission readback showed `authenticated` had **SELECT only** on `public.vendor_profiles`, despite existing RLS policies `vendor_profiles_owner_insert` and `vendor_profiles_owner_update`. RLS policies do **not** supply SQL table/column privileges; authenticated inserts/upserts were denied. No production runtime error cluster appeared because the action caught the database error and redirected with a generic message.

## Repair
1. Applied narrowly scoped Postgres column-level `INSERT` for business-profile registration fields and `UPDATE` for owner-editable business/contact and onboarding timestamp fields. **No table-wide INSERT/UPDATE permission** granted. Protected `verification_status`, `marketplace_status`, suspension and review fields remain inaccessible to Vendor updates. Migration versioned at `supabase/migrations/20261130171500_vendor_profile_owner_safe_grants.sql`.
2. Replaced generic `vendor_profiles.upsert` with an explicit **insert for new profile, update for existing pending profile**, avoiding PostgreSQL `ON CONFLICT` attempts to update immutable ID or privileged columns.
3. Made campus association submission retry-safe: check existing institution application first; retain pending rows; never silently reset Admin decisions from approved/rejected to pending.
4. Added server-side error **codes only** for support diagnosis (no PII or documents in logs) and release invariants to `scripts/phase7f-check.mjs`.
5. Preserved existing Vendor records, Admin approvals, RLS ownership checks, verification document privacy, and service category logic.

## Tests performed
- With local transaction JWT claim emulation and role `authenticated`, a Vendor owner successfully inserted a profile and updated allowed fields. SQL transaction rolled back.
- A complete onboarding DB transaction successfully inserted 1 Vendor profile, 1 pending institution application, 1 service and 1 pending verification document record, then set onboarding timestamps; all changes rolled back.
- Post-rollback counts for fixture profile and service both 0.
- Column privilege readback: authenticated `UPDATE` for `verification_status` = FALSE, `marketplace_status` = FALSE.
- GitHub Actions run [46460627857](https://github.com/Wikis-tech/campuslink/actions/runs/46460627857) **SUCCESS**, including regression invariants, TypeScript, npm audit and production Next.js build.
- Latest matching Vercel V3 preview **READY**, commit `b9fca3553e685653e9caccd142e4a7f258906a70`.
- No real live end-to-end user form submission or storage upload was executed through a browser in this automated review. **Human acceptance remains mandatory**.

## Human retest
1. Visit latest V3 preview and sign into the *same preview host* as a test Vendor (production login cookie will not carry over).
2. Complete onboarding with approved file type/size, existing institution and category, optionally `Other campus services`. Submit once.
3. Confirm redirect to Vendor dashboard with `onboarding=complete`, and pending (not automatically approved) identity/campus states.
4. As authorised Admin, verify pending business, campus, service, and private evidence record. Check Admin can review the evidence but other Vendors and Students cannot.
5. Test partially completed onboarding retry, switch campus categories, and invalid files. Confirm failures show actionable errors without duplicate campus/service entries.
6. Repeat in the production environment only **after promoting** the reviewed deployment and confirming its actual commit and environment values.

**Status:** Root-cause database permission fixed and roll-back SQL + build gates passed. Logged-in browser acceptance and production promotion remain outstanding.
