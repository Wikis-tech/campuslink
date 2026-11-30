-- CampusMode Stage 4: repair Vendor onboarding while preserving administrative controls.
-- The authenticated role had SELECT only on vendor_profiles, so owner inserts
-- failed before campus/service/document records could be saved.
-- Deliberately grant ONLY public fields: verification, suspension,
-- marketplace status, review counters and other protected fields remain
-- service-role / privileged Admin controlled.
grant insert (
  id, business_name, slug, description, whatsapp_number,
  business_email, website_url, location_text, vendor_type
) on public.vendor_profiles to authenticated;

grant update (
  business_name, slug, description, whatsapp_number,
  business_email, website_url, location_text, vendor_type,
  onboarding_completed_at, verification_submitted_at
) on public.vendor_profiles to authenticated;

-- This assumes the existing vendor_profiles_owner_insert/owner_update
-- ownership RLS policies remain enabled. Never replace them with
-- USING (true), broad table-wide UPDATE, or public write access.
