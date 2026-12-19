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
import { requireSession, type DashboardSession } from '@/lib/dashboard/auth'
import { lagosDate } from '@/lib/dashboard/dates'
import { formatDate } from '@/lib/dashboard/format'

export const dynamic = 'force-dynamic'

/** Placeholder team labels that carry no real team information. */
const GENERIC_TEAM_LABELS = new Set(['exco'])

function teamLabel(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed || undefined
  }
  if (value && typeof value === 'object' && 'name' in value) {
    const name = (value as { name?: unknown }).name
    return typeof name === 'string' && name.trim() ? name.trim() : undefined
  }
  return undefined
}

function isGenericTeam(label: string): boolean {
  return GENERIC_TEAM_LABELS.has(label.toLowerCase())
}

/**
 * Split the session's team data into the teams this executive leads or
 * assists over and the teams they belong to as members. The two sets can
 * differ: a Media lead may also hold membership in Technical.
 */
function resolveExcoTeams(session: DashboardSession): {
  ledTeams: string[]
  memberTeams: string[]
} {
  const led = new Map<string, 'Lead' | 'Assistant'>()

  for (const position of session.access.positions) {
    if (position.status !== 'approved' || position.kind !== 'team') continue
    const label = position.teamName || teamLabel(position.team) || position.teamKey
    if (!label || isGenericTeam(label)) continue
    const rank = position.rank === 'assistant' ? 'Assistant' : 'Lead'
    // A lead position outranks an assistant position on the same team.
    if (!led.has(label) || rank === 'Lead') led.set(label, rank)
  }

  // Legacy denormalised field, used only when no approved team position exists.
  if (led.size === 0 && session.leadingTeam && !isGenericTeam(session.leadingTeam)) {
    led.set(session.leadingTeam, 'Lead')
  }

  const member = new Set<string>()
  const addMember = (label?: string) => {
    if (label && !isGenericTeam(label)) member.add(label)
  }
  for (const team of session.teams ?? []) addMember(teamLabel(team))
  addMember(teamLabel(session.team))
  for (const membership of session.access.memberships) {
    if (membership.status !== 'verified') continue
    addMember(membership.teamName || teamLabel(membership.team) || membership.teamKey)
  }

  return {
    ledTeams: Array.from(led, ([label, rank]) => `${label} (${rank})`),
    memberTeams: Array.from(member),
  }
}

export default async function SettingsPage() {
  const session = await requireSession()
  const today = formatDate(lagosDate())
  const { ledTeams, memberTeams } = resolveExcoTeams(session)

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
        ledTeams={ledTeams}
        memberTeams={memberTeams}
        profileImageUrl={session.profileImageUrl}
      />
    </PageContainer>
  )
}
