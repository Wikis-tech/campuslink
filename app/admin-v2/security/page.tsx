import { notFound } from 'next/navigation'
import { ShieldAlert, ShieldCheck, Activity, LockKeyhole, AlertTriangle } from 'lucide-react'
import { createAdminClient } from '@/lib/supabase/admin'
import { requireAdminContext } from '../lib'
import './security-centre.css'

export const dynamic = 'force-dynamic'
export const revalidate = 0

type EventRow = {
  id: number
  occurred_at: string
  event_type: string
  severity: 'info' | 'review' | 'urgent'
  outcome: string
  actor_id: string | null
  source_hash: string | null
  details: Record<string, string | number | boolean | null> | null
}

const compact = (value: string | null) => value ? value.slice(0, 10) + '…' : '—'
function renderWhen(date: string) {
  return new Date(date).toLocaleString('en-NG', { timeZone: 'Africa/Lagos', dateStyle: 'medium', timeStyle: 'short' })
}

export default async function SecurityCentrePage() {
  const context = await requireAdminContext()
  if (context.globalRole !== 'super_admin') notFound()

  // Service-role reads are exclusively in this Super Admin + AAL2 server route.
  // security_events is not selectable by anon or authenticated PostgREST roles.
  const admin = createAdminClient()
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  const [eventResult, auditResult, attemptResult] = await Promise.all([
    admin.from('security_events')
      .select('id,occurred_at,event_type,severity,outcome,actor_id,source_hash,details')
      .order('occurred_at', { ascending: false }).limit(200),
    admin.from('audit_logs')
      .select('id,created_at,action,actor_id,entity_type')
      .order('created_at', { ascending: false }).limit(40),
    admin.from('admin_login_attempts')
      .select('id,attempt_key,success,attempted_at')
      .gte('attempted_at', cutoff).order('attempted_at', { ascending: false }).limit(150),
  ])
  const events = (eventResult.data || []) as EventRow[]
  const recent = events.filter((event) => event.occurred_at >= cutoff)
  const urgent = recent.filter((event) => event.severity === 'urgent')
  const review = recent.filter((event) => event.severity === 'review')
  const failedAttempts = (attemptResult.data || []).filter((attempt) => !attempt.success)
  const groups = new Map<string, number>()
  for (const attempt of failedAttempts) {
    const key = attempt.attempt_key || 'unknown'
    groups.set(key, (groups.get(key) || 0) + 1)
  }
  const repeated = [...groups.values()].filter((count) => count >= 5).length
  const hasError = Boolean(eventResult.error || auditResult.error || attemptResult.error)

  return (
    <>
      <header className="admin-topbar cm-security-top">
        <div>
          <span className="admin-pill"><ShieldCheck size={15}/> Super Admin only · MFA protected</span>
          <h1>Security Centre</h1>
          <p>Review trusted server events, sign-in anomalies and existing platform audit activity.</p>
        </div>
      </header>
      {hasError ? <section className="admin-section cm-security-warning"><AlertTriangle size={18}/> One or more monitoring sources could not be loaded. Check connection and database permissions.</section> : null}
      <section className="cm-security-metrics" aria-label="Security events in the last 24 hours">
        <article className="admin-stat"><span><Activity size={16}/> Events · 24h</span><strong>{recent.length}</strong><small>Observed server-side security signals</small></article>
        <article className="admin-stat"><span><ShieldAlert size={16}/> Urgent · 24h</span><strong>{urgent.length}</strong><small>High-priority events for investigation</small></article>
        <article className="admin-stat"><span><AlertTriangle size={16}/> Review · 24h</span><strong>{review.length}</strong><small>Unusual or rejected actions</small></article>
        <article className="admin-stat"><span><LockKeyhole size={16}/> Failed Admin attempts · 24h</span><strong>{failedAttempts.length}</strong><small>{repeated} hashed identifiers with ≥5 failed attempts</small></article>
      </section>
      <section className="admin-section">
        <div className="admin-section-head">
          <div><h2>Security signals</h2><p>Newest 200 events. Colours indicate review priority, not proof of an attack. All times shown in Lagos time.</p></div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table cm-security-table">
            <thead><tr><th>When</th><th>Priority</th><th>Event</th><th>Result</th><th>Actor</th><th>Source (hashed)</th></tr></thead>
            <tbody>
              {events.map((event) => <tr key={event.id}>
                <td>{renderWhen(event.occurred_at)}</td>
                <td><span className={'cm-security-level cm-security-' + event.severity}>{event.severity}</span></td>
                <td><strong>{event.event_type.replaceAll('.', ' ').replaceAll('_',' ')}</strong></td>
                <td>{event.outcome}</td>
                <td><span className="admin-sub">{compact(event.actor_id)}</span></td>
                <td><span className="admin-sub">{compact(event.source_hash)}</span></td>
              </tr>)}
              {!events.length ? <tr><td colSpan={6}><div className="empty-admin">No new security events have been recorded. Monitoring begins when server actions emit events; historical sign-ins are not backfilled.</div></td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>
      <section className="admin-section">
        <div className="admin-section-head"><div><h2>Existing audit activity</h2><p>Recent 40 existing operational events. Sensitive metadata is intentionally not shown here.</p></div></div>
        <div className="admin-table-wrap"><table className="admin-table cm-security-table">
          <thead><tr><th>When</th><th>Action</th><th>Entity</th><th>Actor</th></tr></thead>
          <tbody>
            {(auditResult.data || []).map((entry) => <tr key={entry.id}>
              <td>{renderWhen(entry.created_at)}</td><td>{String(entry.action).replaceAll('_',' ')}</td>
              <td>{entry.entity_type}</td><td><span className="admin-sub">{compact(entry.actor_id)}</span></td>
            </tr>)}
            {!auditResult.data?.length ? <tr><td colSpan={4}>No operational audit actions recorded.</td></tr> : null}
          </tbody>
        </table></div>
      </section>
      <section className="admin-section cm-security-help">
        <h2>Interpreting alerts</h2>
        <p><strong>Information:</strong> expected account events. <strong>Review:</strong> rejected passwords or unusual attempts requiring context. <strong>Urgent:</strong> an access-control block or rate-limit trigger. A new IP alone is not proof of compromise.</p>
        <p>Never store passwords, one-time codes, tokens, full IP addresses or payment credentials in these records. Login history here is limited to instrumented server-side Admin actions; Supabase Auth and Vercel logs require separate review for full platform visibility.</p>
      </section>
    </>
  )
}
