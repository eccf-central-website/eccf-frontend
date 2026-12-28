import type { WorkerMembership } from '@/types'

/**
 * Client-safe team scoping helpers for the Workers workspace.
 *
 * Team leads must only see and decide membership requests for the operational
 * team(s) they lead. Team names are compared after trimming/normalizing the
 * optional " Team" suffix, using exact matches so that "Media Team" never
 * accidentally matches "Drama & Creative Media Team".
 */

export interface LeaderTeamScope {
  teamIds: string[]
  teamKeys: string[]
  teamNames: string[]
}

interface LeaderScopeSession {
  team?: string | null
  leadingTeam?: string | null
  access?: {
    leadsTeamIds?: string[] | null
    leadsTeamKeys?: string[] | null
    positions?: Array<{
      kind?: string
      status?: string
      teamName?: string | null
      teamKey?: string | null
      team?: { name?: string | null; key?: string | null } | string | null
    }> | null
  } | null
}

export function normalizeTeamName(team?: string | null): string {
  if (!team) return ''
  return team
    .toLowerCase()
    .trim()
    .replace(/(?:\s+team)+$/i, '')
    .trim()
}

export function teamNamesEqual(
  left?: string | null,
  right?: string | null
): boolean {
  const normalizedLeft = normalizeTeamName(left)
  const normalizedRight = normalizeTeamName(right)
  return Boolean(
    normalizedLeft && normalizedRight && normalizedLeft === normalizedRight
  )
}

const MEDIA_TEAM_NAME_ALIASES = new Set([
  'media',
  'publicity',
  'media & publicity',
  'media/publicity',
  'media & technical',
  'media/technical',
  'media-technical',
  'media technical',
])

const MEDIA_TEAM_KEYS = new Set([
  'media',
  'media-team',
  'media-technical',
  'media---technical',
  'team-media---technical',
])

/**
 * Exact match for the Media Team only. "Drama & Creative Media Team" is a
 * separate team and must never count as Media Team.
 */
export function isMediaTeamName(name?: string | null): boolean {
  const normalized = normalizeTeamName(name)
  return Boolean(normalized && MEDIA_TEAM_NAME_ALIASES.has(normalized))
}

export function isMediaTeamKey(key?: string | null): boolean {
  return Boolean(key && MEDIA_TEAM_KEYS.has(key.trim().toLowerCase()))
}

/**
 * Legacy free-text office titles such as "Media Coordinator" or
 * "Media Team Lead". Drama/Creative titles are explicitly excluded so a
 * "Drama & Creative Media Team Lead" is not treated as Media Team.
 */
export function isMediaPositionTitle(title?: string | null): boolean {
  if (!title) return false
  const tokens = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (tokens.length === 0) return false
  if (
    tokens.includes('drama') ||
    tokens.includes('thespian') ||
    tokens.includes('creative')
  ) {
    return false
  }
  return tokens.includes('media') || tokens.includes('publicity')
}

function splitTeamNames(value: string | string[] | null | undefined): string[] {
  const values = Array.isArray(value) ? value : [value]
  return values
    .flatMap((team) => (typeof team === 'string' && team ? team.split(',') : []))
    .map(normalizeTeamName)
    .filter(Boolean)
}

export function matchesWorkerTeam(
  worker: { team?: string; teams?: string[] },
  targetTeamOrTeams: string | string[] | null | undefined
): boolean {
  if (!targetTeamOrTeams || targetTeamOrTeams === 'all') return true
  const targets = splitTeamNames(targetTeamOrTeams)
  if (targets.length === 0) return false

  const workerTeams = splitTeamNames([
    worker.team || '',
    ...(Array.isArray(worker.teams) ? worker.teams : []),
  ])
  return workerTeams.some((team) => targets.includes(team))
}

export function buildLeaderTeamScope(session: LeaderScopeSession): LeaderTeamScope {
  const teamIds = Array.from(
    new Set((session.access?.leadsTeamIds || []).filter(Boolean))
  )
  const teamKeys = Array.from(
    new Set((session.access?.leadsTeamKeys || []).filter(Boolean))
  )
  const teamNames = new Set<string>()

  const addName = (name?: string | null) => {
    if (name && normalizeTeamName(name)) teamNames.add(name.trim())
  }

  addName(session.leadingTeam)
  for (const position of session.access?.positions || []) {
    if (position.kind !== 'team' || position.status !== 'approved') continue
    addName(position.teamName)
    if (position.team && typeof position.team === 'object') {
      addName(position.team.name)
    }
  }

  // Legacy team leads without structured approved positions fall back to the
  // session's resolved team. Do not use `session.teams` here: that is the
  // leader's own membership list, not the teams they are authorized to lead.
  if (
    teamNames.size === 0 &&
    teamIds.length === 0 &&
    teamKeys.length === 0
  ) {
    addName(session.team)
  }

  return { teamIds, teamKeys, teamNames: Array.from(teamNames) }
}

export type TeamScopedMembership = Pick<
  WorkerMembership,
  'team' | 'teamId' | 'teamKey' | 'teamName'
>

export function membershipInLeaderScope(
  membership: TeamScopedMembership,
  scope: LeaderTeamScope
): boolean {
  const teamObj =
    membership.team && typeof membership.team === 'object'
      ? membership.team
      : undefined
  const teamId =
    membership.teamId ||
    teamObj?._id ||
    teamObj?._ref ||
    (typeof membership.team === 'string' ? membership.team : undefined)
  const teamKey = membership.teamKey || teamObj?.key
  if (teamId && scope.teamIds.includes(teamId)) {
    return true
  }
  if (teamKey && scope.teamKeys.includes(teamKey)) {
    return true
  }

  const teamName =
    membership.teamName ||
    teamObj?.name ||
    (typeof membership.team === 'string' ? membership.team : undefined)
  const normalized = normalizeTeamName(teamName)
  if (!normalized) return false

  return scope.teamNames.some(
    (leaderTeam) => normalizeTeamName(leaderTeam) === normalized
  )
}

/**
 * Whether this worker still needs a decision from the scoped team leader.
 * Multi-team workers are only "pending" for a leader while one of that
 * leader's own memberships is still pending; another team's pending membership
 * must not keep them in this leader's approvals queue.
 */
export function hasPendingMembershipInLeaderScope(
  worker: { memberships?: WorkerMembership[]; verificationStatus?: string },
  scope: LeaderTeamScope
): boolean {
  const memberships = Array.isArray(worker.memberships) ? worker.memberships : []
  if (memberships.length > 0) {
    return memberships.some(
      (membership) =>
        membership.status === 'pending' &&
        membershipInLeaderScope(membership, scope)
    )
  }
  return (worker.verificationStatus || 'verified') === 'pending'
}

export function hasVerifiedMembershipInLeaderScope(
  worker: { memberships?: WorkerMembership[]; verificationStatus?: string },
  scope: LeaderTeamScope
): boolean {
  const memberships = Array.isArray(worker.memberships) ? worker.memberships : []
  if (memberships.length > 0) {
    const scoped = memberships.filter((membership) =>
      membershipInLeaderScope(membership, scope)
    )
    if (scoped.length > 0) {
      return (
        scoped.some((membership) => membership.status === 'verified') &&
        !scoped.some((membership) => membership.status === 'pending')
      )
    }
    return false
  }
  return (worker.verificationStatus || 'verified') === 'verified'
}
