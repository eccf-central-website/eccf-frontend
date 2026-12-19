/**
 * Personal Settings — app/(dashboard)/dashboard/settings/page.tsx
 *
 * Every signed-in dashboard user can manage their own profile photo, review
 * the identity details attached to their account, and pick a theme.
 * Workforce operations live elsewhere: approvals and offboarding are on
 * /dashboard/workers, and executive roster imports are on /dashboard/executives.
 */

import PageContainer from '@/components/dashboard/shell/PageContainer'
import SettingsClient from '@/components/dashboard/settings/SettingsClient'
import { PageHeader } from '@/components/dashboard/ui/page-header'
import { requireSession } from '@/lib/dashboard/auth'
import { lagosDate } from '@/lib/dashboard/dates'
import { formatDate } from '@/lib/dashboard/format'

export const dynamic = 'force-dynamic'

export default async function SettingsPage() {
  const session = await requireSession()
  const today = formatDate(lagosDate())

  return (
    <PageContainer>
      <PageHeader
        eyebrow={today}
        title="Settings"
        description="Manage your profile photo, identity details, and appearance preferences."
      />

      <SettingsClient
        name={session.name}
        email={session.email}
        role={session.role}
        team={session.team}
        teams={session.teams}
        excoPosition={session.excoPosition}
        hall={session.hall}
        profileImageUrl={session.profileImageUrl}
      />
    </PageContainer>
  )
}
