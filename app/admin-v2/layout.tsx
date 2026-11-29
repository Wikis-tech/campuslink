import type { Metadata } from 'next'
import Link from 'next/link'
import { BarChart3, Building2, CalendarRange, FolderKanban, GraduationCap, LayoutDashboard, LifeBuoy, Mail, MessageSquareText, Palette, ShieldAlert, ShieldCheck, Shield, Store, UserCog, ShoppingBag } from 'lucide-react'
import { ThemeToggle } from '@/components/theme-toggle'
import { AdminMobileNav } from '@/components/admin-mobile-nav'
import { AdminSessionGuard } from '@/components/admin-session-guard'
import { createClient } from '@/lib/supabase/server'
import { requireAdminContext } from './lib'
import './admin.css'

export const metadata: Metadata = { robots: { index: false, follow: false, noarchive: true } }

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const context = await requireAdminContext()
  const supabase = await createClient()
  const { data: userData } = await supabase.auth.getUser()
  const email = userData.user?.email || 'admin'
  const roleLabel = context.globalRole
    ? context.globalRole.replaceAll('_', ' ')
    : context.schoolAssignments.length === 1
      ? context.schoolAssignments[0].role.replaceAll('_', ' ')
      : 'school admin'

  const role = context.globalRole
  const isSchoolAdmin = !context.isGlobalAdmin
  const canSeeMarketplace = isSchoolAdmin || ['super_admin','operations_admin','verification_admin','support_admin','analyst'].includes(role || '')
  const canSeeCampusIntelligence = isSchoolAdmin || ['super_admin','operations_admin','content_admin'].includes(role || '')
  const canSeeSafety = isSchoolAdmin || ['super_admin','operations_admin','support_admin'].includes(role || '')
  const canSeeStudents = isSchoolAdmin || ['super_admin','operations_admin','verification_admin','support_admin','analyst'].includes(role || '')
  const canSeeVendors = isSchoolAdmin || ['super_admin','operations_admin','verification_admin','support_admin','analyst'].includes(role || '')
  const canSeeReviews = isSchoolAdmin || ['super_admin','operations_admin','support_admin','content_admin','analyst'].includes(role || '')
  const canSeeReports = isSchoolAdmin || ['super_admin','operations_admin','support_admin','analyst'].includes(role || '')
  const canSeeSchools = ['super_admin','operations_admin','content_admin'].includes(role || '')
  const canSeeCategories = ['super_admin','operations_admin','content_admin'].includes(role || '')
  const canSeeAdmins = ['super_admin','operations_admin'].includes(role || '')
  const canSeeAudit = ['super_admin','operations_admin','analyst'].includes(role || '')
  const canSeeCommunications = isSchoolAdmin || ['super_admin','operations_admin','content_admin','verification_admin'].includes(role || '')

  return (
    <main className="admin-app admin-fiverr-app">
      <AdminSessionGuard/>
      <AdminMobileNav email={email} role={roleLabel} globalRole={context.globalRole} isGlobalAdmin={context.isGlobalAdmin}/>
      <div className="admin-shell">
        <aside className="admin-sidebar admin-fiverr-sidebar">
          <Link prefetch={false} href="/control-center" className="admin-brand" aria-label="CampusMode Admin home"><img src="/brand/logo" alt="CampusMode" style={{ width: 132, height: 42, objectFit: 'contain', objectPosition: 'left center' }} /><span>Admin</span></Link>
          <div className="admin-sidebar-tools">
            <div className="admin-profile-card"><span className="admin-profile-avatar">{email.slice(0,1).toUpperCase()}</span><div><strong>{email}</strong><small>{roleLabel}</small></div></div>
            <div className="admin-role"><strong>{roleLabel}</strong>{context.isGlobalAdmin ? 'Global control-plane access' : `${context.schoolAssignments.length} school assignment${context.schoolAssignments.length === 1 ? '' : 's'}`}</div>
            <ThemeToggle />
          </div>
          <nav className="admin-nav">
            <Link prefetch={false} href="/control-center"><LayoutDashboard /> Overview</Link>
            {canSeeMarketplace ? <Link prefetch={false} href="/control-center/marketplace"><ShoppingBag /> Marketplace</Link> : null}
            {canSeeCampusIntelligence ? <Link prefetch={false} href="/control-center/campus-intelligence"><CalendarRange /> Campus Intelligence</Link> : null}
            {canSeeSafety ? <Link prefetch={false} href="/control-center/safety"><ShieldAlert /> Trust & Safety</Link> : null}
            {canSeeSchools ? <Link prefetch={false} href="/control-center/schools"><Building2 /> Schools</Link> : null}
            {canSeeStudents ? <Link prefetch={false} href="/control-center/students"><GraduationCap /> Students</Link> : null}
            {canSeeVendors ? <Link prefetch={false} href="/control-center/vendors"><Store /> Vendors</Link> : null}
            {canSeeReviews ? <Link prefetch={false} href="/control-center/reviews"><MessageSquareText /> Reviews</Link> : null}
            {canSeeReports ? <Link prefetch={false} href="/control-center/reports"><LifeBuoy /> Reports</Link> : null}
            {canSeeCommunications ? <Link prefetch={false} href="/control-center/communications"><Mail /> Communications</Link> : null}
            {canSeeCategories ? <Link prefetch={false} href="/control-center/categories"><FolderKanban /> Categories</Link> : null}
            {canSeeAdmins ? <Link prefetch={false} href="/control-center/admins"><UserCog /> Admins</Link> : null}
            {canSeeAudit ? <Link prefetch={false} href="/control-center/audit"><BarChart3 /> Audit</Link> : null}
            {context.globalRole === 'super_admin' ? <Link prefetch={false} href="/control-center/security"><Shield /> Security Centre</Link> : null}
            {context.globalRole === 'super_admin' ? <Link prefetch={false} href="/control-center/branding"><Palette /> Branding</Link> : null}
          </nav>
          <div className="admin-sidebar-foot">
            <div className="admin-security-note"><ShieldCheck size={15}/> Auto sign-out after 20 minutes idle</div>
            <form action="/auth/signout" method="post"><button type="submit">Sign out</button></form>
          </div>
        </aside>
        <section className="admin-main">{children}</section>
      </div>
    </main>
  )
}
