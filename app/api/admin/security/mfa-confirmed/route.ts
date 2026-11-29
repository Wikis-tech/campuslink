import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { recordSecurityEvent } from '@/lib/security-events'

// Called after a genuine browser MFA verification. Never trust a client claim
// that MFA succeeded: recheck the authenticated AAL2 session and membership.
export async function POST(request: Request) {
  const origin = request.headers.get('origin')
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ ok: false }, { status: 403, headers: { 'Cache-Control': 'no-store' } })
  }
  const supabase = await createClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ ok: false }, { status: 401 })

  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
  if (aal?.currentLevel !== 'aal2') return NextResponse.json({ ok: false }, { status: 403 })

  const admin = createAdminClient()
  const [{ data: global }, { data: school }] = await Promise.all([
    admin.from('admin_memberships').select('user_id').eq('user_id', user.id).eq('is_active', true).maybeSingle(),
    admin.from('institution_admin_assignments').select('user_id').eq('user_id', user.id).eq('is_active', true).limit(1),
  ])
  if (!global && !(school || []).length) return NextResponse.json({ ok: false }, { status: 403 })

  const cutoff = new Date(Date.now() - 2 * 60_000).toISOString()
  const { data: recent } = await admin.from('security_events').select('id')
    .eq('actor_id', user.id).eq('event_type', 'admin.login.mfa_verified')
    .gte('occurred_at', cutoff).limit(1)
  if (!recent?.length) {
    await recordSecurityEvent({
      eventType: 'admin.login.mfa_verified', severity: 'info',
      outcome: 'success', actorId: user.id, details: { method: 'totp', result: 'aal2' },
    })
  }
  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'private, no-store' } })
}
