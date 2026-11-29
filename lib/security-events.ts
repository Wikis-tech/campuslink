import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'

export type SecuritySeverity = 'info' | 'review' | 'urgent'
type Outcome = 'success' | 'failure' | 'blocked' | 'observed'

/** Only trusted server actions may submit security events.
 * Never log passwords, access tokens, OTP codes or unredacted IP addresses.
 */
export async function recordSecurityEvent(event: {
  eventType: string
  severity: SecuritySeverity
  outcome: Outcome
  actorId?: string | null
  sourceHash?: string | null
  subjectHash?: string | null
  entityType?: string | null
  entityId?: string | null
  details?: Record<string, string | number | boolean | null>
}): Promise<void> {
  const safeDetails: Record<string, string | number | boolean | null> = {}
  // Explicit allowlist prevents accidental secret-bearing metadata in logs.
  const permitted = ['reason', 'scope', 'threshold', 'method', 'result', 'role']
  for (const key of permitted) {
    const value = event.details?.[key]
    if (typeof value === 'string') safeDetails[key] = value.slice(0, 80)
    else if (typeof value === 'boolean' || typeof value === 'number') safeDetails[key] = value
  }
  const { error } = await createAdminClient().from('security_events').insert({
    event_type: event.eventType.slice(0, 80),
    severity: event.severity,
    outcome: event.outcome,
    actor_id: event.actorId || null,
    source_hash: event.sourceHash || null,
    subject_hash: event.subjectHash || null,
    entity_type: event.entityType || null,
    entity_id: event.entityId || null,
    details: safeDetails,
  })
  if (error) console.error('CampusMode security event capture failed', { code: error.code })
}
