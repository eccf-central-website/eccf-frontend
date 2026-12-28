import 'server-only'
import { isChaplainPrivilegeTitle } from './rbac'
import {
  isMediaPositionTitle,
  isMediaTeamKey,
  isMediaTeamName,
} from './worker-team-scope'

/**
 * Pure RBAC & Access Derivation Engine â€” lib/dashboard/access.ts
 *
 * Implements ADR-003 and SDD Â§6.2.
 * Pure, deterministic mapping from Sanity worker document to computed capabilities.
 * Enforces:
 * - Only approved positions count.
 * - CSGB includes President, VP Admin, VP Evangelism, General Secretary, and Prayer Team Lead.
 * - Finance access is granted exclusively to approved Finance Team Lead / Assistant.
 * - Media access is granted to approved Media Team Lead / Assistant.
 * - Welfare access is granted to approved Welfare Team Lead / Assistant and Hall Reps.
 */

export interface WorkerPosition {
  _key?: string
  kind: 'team' | 'hall' | 'csgb'
  team?: { _ref?: string; _id?: string; name?: string; key?: string } | string
  teamId?: string
  teamKey?: string
  teamName?: string
  csgbRole?: { _ref?: string; _id?: string; title?: string; key?: string; canApproveExecutives?: boolean } | string
  csgbRoleId?: string
  csgbRoleKey?: string
  canApproveExecutives?: boolean
  hallRef?: { _ref?: string; _id?: string; name?: string } | string
  hallId?: string
  hall?: string
  office?: string
  systemRole?: 'chaplain' | string
  rank?: 'lead' | 'assistant'
  status: 'pending' | 'approved' | 'rejected'
  submittedAt?: string
  /** Full name of the leader who approved/declined this position. */
  decidedBy?: string
  /** Worker document ID of that leader, for auditing. */
  decidedById?: string
  /** The approving leader's post at the time of the decision. */
  decidedByRole?: string
  decidedAt?: string
}

export interface WorkerMembership {
  _key?: string
  team?: { _ref?: string; _id?: string; name?: string; key?: string } | string
  teamId?: string
  teamKey?: string
  teamName?: string
  status: 'pending' | 'verified' | 'rejected'
  decidedBy?: string
  decidedById?: string
  decidedByRole?: string
  decidedAt?: string
}

export interface WorkerAccess {
  workerId: string
  fullName: string
  email: string
  clerkUserId?: string
  isExecutive: boolean
  isPresident: boolean
  isVP: boolean
  /** Vice President — Admin / Brothers' Coordinator (the privileged Settings gate). */
  isVPAdmin: boolean
  isCSGB: boolean
  isPrayerCoordinator: boolean
  isFinance: boolean
  isWelfare: boolean
  isMedia: boolean
  isChaplain: boolean
  /**
   * Explicit authority to approve executive appointments. Comes from the
   * `canApproveExecutives` flag on an approved CSGB role (or the worker-level
   * fallback when no positions exist), with the President as the final fallback.
   *
   * Kept separate from `isPresident`: holding an approver flag must never make a
   * Vice President or General Secretary read as the President.
   */
  canApproveExecutives: boolean
  leadsTeamIds: string[]
  leadsTeamKeys: string[]
  repsHalls: string[]
  titles: string[]
  positions: WorkerPosition[]
  memberships: WorkerMembership[]
  [key: string]: unknown
}

export interface RawWorkerPosition {
  _key?: string
  kind: 'team' | 'hall' | 'csgb'
  team?: { _ref?: string; _id?: string; name?: string; key?: string } | string
  teamId?: string
  teamKey?: string
  teamName?: string
  csgbRole?: { _ref?: string; _id?: string; title?: string; key?: string; canApproveExecutives?: boolean } | string
  csgbRoleId?: string
  csgbRoleKey?: string
  canApproveExecutives?: boolean
  hallRef?: { _ref?: string; _id?: string; name?: string } | string
  hallId?: string
  hall?: string
  office?: string
  systemRole?: 'chaplain' | string
  rank?: 'lead' | 'assistant'
  status?: 'pending' | 'approved' | 'rejected'
  decidedBy?: string
  decidedById?: string
  decidedByRole?: string
  decidedAt?: string
}

export interface RawWorkerMembership {
  _key?: string
  team?: { _ref?: string; _id?: string; name?: string; key?: string } | string
  teamId?: string
  teamKey?: string
  teamName?: string
  status?: 'pending' | 'verified' | 'rejected'
  decidedBy?: string
  decidedById?: string
  decidedByRole?: string
  decidedAt?: string
}

export interface RawWorkerDoc {
  _id?: string
  fullName?: string
  email?: string
  clerkUserId?: string
  canApproveExecutives?: boolean
  positions?: RawWorkerPosition[]
  memberships?: RawWorkerMembership[]
  [key: string]: unknown
}

/** "Vice President (Admin)" → ["vice", "president", "admin"]. */
function officeTokens(value?: string): string[] {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
}

/**
 * The President is the President — never a Vice President or Deputy.
 * Substring matching here previously made every "Vice President" a President.
 */
function isPresidentTitle(office?: string, roleKey?: string): boolean {
  if (roleKey === 'president') return true
  const tokens = officeTokens(office)
  return tokens.includes('president') && !tokens.includes('vice') && !tokens.includes('deputy')
}

function isVicePresidentTitle(office?: string): boolean {
  const tokens = officeTokens(office)
  return tokens.includes('vp') || (tokens.includes('vice') && tokens.includes('president'))
}

function isVpAdminTitle(office?: string, roleKey?: string): boolean {
  if (roleKey === 'vp-admin') return true
  const tokens = officeTokens(office)
  return isVicePresidentTitle(office) && tokens.includes('admin')
}

export function deriveAccess(worker: RawWorkerDoc | null | undefined): WorkerAccess {
  if (!worker) {
    return {
      workerId: '',
      fullName: '',
      email: '',
      isExecutive: false,
      isPresident: false,
      isVP: false,
      isVPAdmin: false,
      isCSGB: false,
      isPrayerCoordinator: false,
      isFinance: false,
      isWelfare: false,
      isMedia: false,
      isChaplain: false,
      canApproveExecutives: false,
      leadsTeamIds: [],
      leadsTeamKeys: [],
      repsHalls: [],
      titles: [],
      positions: [],
      memberships: [],
    }
  }

  // Parse structured positions
  const rawPositions: RawWorkerPosition[] = Array.isArray(worker.positions) ? worker.positions : []
  const parsedPositions: WorkerPosition[] = rawPositions.map((pos) => {
    const teamObj = typeof pos.team === 'object' && pos.team !== null ? pos.team : undefined
    const teamId = pos.teamId || teamObj?._id || teamObj?._ref || (typeof pos.team === 'string' ? pos.team : undefined)
    const teamKey = pos.teamKey || teamObj?.key || undefined
    const teamName = teamObj?.name || pos.teamName || undefined

    const isCsgb = pos.kind === 'csgb'
    const csgbObj = isCsgb && typeof pos.csgbRole === 'object' && pos.csgbRole !== null ? pos.csgbRole : undefined
    const csgbRoleId = isCsgb ? (pos.csgbRoleId || csgbObj?._id || csgbObj?._ref || (typeof pos.csgbRole === 'string' ? pos.csgbRole : undefined)) : undefined
    const csgbRoleKey = isCsgb ? (pos.csgbRoleKey || csgbObj?.key || undefined) : undefined
    const office = isCsgb ? (pos.office || csgbObj?.title || undefined) : undefined
    const canApproveExecutives = isCsgb && Boolean(pos.canApproveExecutives || csgbObj?.canApproveExecutives)

    const isHall = pos.kind === 'hall'
    const hallObj = isHall && typeof pos.hallRef === 'object' && pos.hallRef !== null ? pos.hallRef : undefined
    const hallId = isHall ? (pos.hallId || hallObj?._id || hallObj?._ref || (typeof pos.hallRef === 'string' ? pos.hallRef : undefined)) : undefined
    const hall = isHall ? (pos.hall || hallObj?.name || undefined) : undefined

    return {
      _key: pos._key,
      kind: pos.kind,
      team: pos.team,
      teamId,
      teamKey,
      teamName,
      csgbRole: pos.csgbRole,
      csgbRoleId,
      csgbRoleKey,
      canApproveExecutives,
      hallRef: pos.hallRef,
      hallId,
      hall,
      office,
      systemRole: pos.systemRole,
      rank: pos.rank || 'lead',
      status: pos.status || 'pending',
      decidedBy: pos.decidedBy,
      decidedById: pos.decidedById,
      decidedByRole: pos.decidedByRole,
      decidedAt: pos.decidedAt,
    }
  })

  // Parse structured memberships
  const rawMemberships: RawWorkerMembership[] = Array.isArray(worker.memberships) ? worker.memberships : []
  const parsedMemberships: WorkerMembership[] = rawMemberships.map((mem) => {
    const teamObj = typeof mem.team === 'object' && mem.team !== null ? mem.team : undefined
    const teamId = mem.teamId || teamObj?._id || teamObj?._ref || (typeof mem.team === 'string' ? mem.team : undefined)
    const teamKey = mem.teamKey || teamObj?.key || undefined
    const teamName = teamObj?.name || mem.teamName || undefined

    return {
      _key: mem._key,
      team: mem.team,
      teamId,
      teamKey,
      teamName,
      status: mem.status || 'pending',
      decidedBy: mem.decidedBy,
      decidedById: mem.decidedById,
      decidedByRole: mem.decidedByRole,
      decidedAt: mem.decidedAt,
    }
  })

  // Filter approved positions
  const approvedPositions = parsedPositions.filter((p) => p.status === 'approved')

  // Backwards compatibility for legacy workers:
  // If no positions array yet, derive from legacy role and isExcoApproved
  const legacyIsExcoApproved = Boolean(worker.isExcoApproved)
  const legacyRole = worker.role as string | undefined
  const legacyExcoPosition = worker.excoPosition as string | undefined
  const hasApprovedPositions = approvedPositions.length > 0

  const isPresident =
    approvedPositions.some(
      (p) => p.kind === 'csgb' && isPresidentTitle(p.office, p.csgbRoleKey)
    ) ||
    (!hasApprovedPositions && legacyIsExcoApproved && isPresidentTitle(legacyExcoPosition))

  const isVP =
    approvedPositions.some(
      (p) => p.kind === 'csgb' && isVicePresidentTitle(p.office)
    ) ||
    (!hasApprovedPositions && legacyIsExcoApproved && isVicePresidentTitle(legacyExcoPosition))

  const isVPAdmin =
    approvedPositions.some(
      (p) => p.kind === 'csgb' && isVpAdminTitle(p.office, p.csgbRoleKey)
    ) ||
    (!hasApprovedPositions && legacyIsExcoApproved && isVpAdminTitle(legacyExcoPosition))

  // Explicit approver authority is separate from the President identity.
  // The President remains the fallback when no explicit flag is stored.
  const canApproveExecutives =
    isPresident ||
    approvedPositions.some((p) => p.kind === 'csgb' && p.canApproveExecutives) ||
    (Boolean(worker.canApproveExecutives) && !hasApprovedPositions)

  const isChaplain =
    approvedPositions.some(
      (p) => p.systemRole === 'chaplain' || isChaplainPrivilegeTitle(p.office)
    ) ||
    (!hasApprovedPositions && legacyIsExcoApproved && isChaplainPrivilegeTitle(legacyExcoPosition)) ||
    worker.role === 'chaplain'

  const isPrayerCoordinator =
    approvedPositions.some(
      (p) =>
        (p.kind === 'csgb' &&
          p.rank !== 'assistant' &&
          !p.office?.toLowerCase().includes('assistant') &&
          !p.office?.toLowerCase().includes('asst') &&
          (p.office?.toLowerCase().includes('prayer') ||
            p.office?.toLowerCase().includes('coordinator') ||
            p.csgbRoleKey === 'prayer-coordinator')) ||
        (p.kind === 'team' && (p.teamKey === 'prayer' || p.teamName?.toLowerCase().includes('prayer')) && p.rank === 'lead')
    ) ||
    (!hasApprovedPositions &&
      legacyIsExcoApproved &&
      legacyExcoPosition?.toLowerCase().includes('prayer') &&
      !legacyExcoPosition?.toLowerCase().includes('assistant') &&
      !legacyExcoPosition?.toLowerCase().includes('asst'))

  const isCSGB =
    isPresident ||
    isVP ||
    isPrayerCoordinator ||
    isChaplain ||
    approvedPositions.some(
      (p) =>
        p.kind === 'csgb' &&
        p.rank !== 'assistant' &&
        !p.office?.toLowerCase().includes('assistant') &&
        !p.office?.toLowerCase().includes('asst')
    ) ||
    approvedPositions.some(
      (p) =>
        p.kind === 'team' &&
        (p.teamKey === 'prayer' || p.teamName?.toLowerCase().includes('prayer')) &&
        p.rank === 'lead'
    ) ||
    (!hasApprovedPositions &&
      legacyIsExcoApproved &&
      (legacyRole === 'admin' ||
        legacyExcoPosition?.toLowerCase().includes('president') ||
        legacyExcoPosition?.toLowerCase().includes('general secretary') ||
        (legacyExcoPosition?.toLowerCase().includes('prayer') &&
          !legacyExcoPosition?.toLowerCase().includes('assistant') &&
          !legacyExcoPosition?.toLowerCase().includes('asst'))))

  const isFinance =
    approvedPositions.some(
      (p) => p.kind === 'team' && (p.teamKey === 'finance' || p.teamName?.toLowerCase().includes('finance'))
    ) ||
    (isCSGB && (isPresident || isVP)) ||
    (!hasApprovedPositions && legacyIsExcoApproved && (legacyRole === 'finance' || legacyExcoPosition?.toLowerCase().includes('financial')))

  const isWelfare =
    isCSGB ||
    approvedPositions.some(
      (p) => p.kind === 'team' && (p.teamKey === 'welfare' || p.teamName?.toLowerCase().includes('welfare'))
    ) ||
    (!hasApprovedPositions && legacyIsExcoApproved && legacyExcoPosition?.toLowerCase().includes('welfare'))

  const isMedia =
    approvedPositions.some((p) => {
      if (p.kind !== 'team') return false
      const teamObj =
        p.team && typeof p.team === 'object' ? p.team : undefined
      return (
        isMediaTeamKey(p.teamKey) ||
        isMediaTeamName(p.teamName) ||
        isMediaTeamKey(teamObj?.key) ||
        isMediaTeamName(teamObj?.name) ||
        (typeof p.team === 'string' && isMediaTeamName(p.team))
      )
    }) ||
    (!hasApprovedPositions && legacyIsExcoApproved && isMediaPositionTitle(legacyExcoPosition))

  const leadsTeamIds = Array.from(
    new Set(
      approvedPositions
        .filter((p) => p.kind === 'team' && p.teamId)
        .map((p) => p.teamId as string)
    )
  )

  const leadsTeamKeys = Array.from(
    new Set(
      approvedPositions
        .filter((p) => p.kind === 'team' && p.teamKey)
        .map((p) => p.teamKey as string)
    )
  )

  const repsHalls = Array.from(
    new Set(
      approvedPositions
        .filter((p) => p.kind === 'hall' && p.hall)
        .map((p) => p.hall as string)
        .concat(legacyIsExcoApproved && legacyRole === 'hall_rep' && worker.hall ? [String(worker.hall)] : [])
    )
  )

  const titles = approvedPositions.map((p) => {
    if (p.kind === 'csgb') return p.office || 'CSGB Officer'
    if (p.kind === 'hall') return `${p.rank === 'assistant' ? 'Assistant ' : ''}Hall Pastor (${p.hall})`
    return p.teamName || 'Team'
  })

  if (titles.length === 0 && legacyExcoPosition) {
    titles.push(legacyExcoPosition)
  }

  const isExecutive = Boolean(isPresident || isCSGB || approvedPositions.length > 0 || (legacyIsExcoApproved && Boolean(legacyRole)))

  return {
    workerId: worker._id || '',
    fullName: worker.fullName || '',
    email: worker.email || '',
    clerkUserId: worker.clerkUserId || undefined,
    isExecutive,
    isPresident: Boolean(isPresident),
    isVP: Boolean(isVP),
    isVPAdmin: Boolean(isVPAdmin),
    isCSGB: Boolean(isCSGB),
    isPrayerCoordinator: Boolean(isPrayerCoordinator),
    isFinance: Boolean(isFinance),
    isWelfare: Boolean(isWelfare),
    isMedia: Boolean(isMedia),
    isChaplain: Boolean(isChaplain),
    canApproveExecutives: Boolean(canApproveExecutives),
    leadsTeamIds,
    leadsTeamKeys,
    repsHalls,
    titles,
    positions: parsedPositions,
    memberships: parsedMemberships,
  }
}

const GENERIC_TEAM_LABELS = new Set([
  'exco',
  'executive',
  'executive council',
  'all',
  'none',
  'general',
  'other',
  'unassigned',
])

function isGenericTeamLabel(value?: string | null): boolean {
  const normalized = (value || '').trim().toLowerCase()
  return !normalized || GENERIC_TEAM_LABELS.has(normalized)
}

/**
 * Derive session `team`, `teams`, and `leadingTeam` from authoritative
 * approved `positions[]` first, falling back to legacy worker fields only when
 * no approved team appointment exists.
 */
export function deriveSessionTeamFields(
  worker: {
    team?: { name?: string } | string | null
    teams?: unknown
    leadingTeam?: { name?: string } | string | null
  },
  access: WorkerAccess
): {
  team: string
  teams: string[]
  leadingTeam?: string
} {
  const approvedTeamPositions = access.positions.filter(
    (p) => p.status === 'approved' && p.kind === 'team'
  )
  const primaryTeamPosition =
    approvedTeamPositions.find((p) => p.rank !== 'assistant') || approvedTeamPositions[0]
  const positionTeamObj =
    primaryTeamPosition?.team && typeof primaryTeamPosition.team === 'object'
      ? primaryTeamPosition.team
      : undefined
  const positionLeadingTeam =
    primaryTeamPosition?.teamName?.trim() ||
    positionTeamObj?.name?.trim() ||
    primaryTeamPosition?.teamKey?.trim() ||
    undefined

  const leadingTeamObj = worker.leadingTeam
  const legacyLeadingTeam = (
    typeof leadingTeamObj === 'string' ? leadingTeamObj : leadingTeamObj?.name
  )?.trim()
  const leadingTeam =
    (!isGenericTeamLabel(positionLeadingTeam) ? positionLeadingTeam : undefined) ||
    (!isGenericTeamLabel(legacyLeadingTeam) ? legacyLeadingTeam : undefined)

  const teamObj = worker.team
  const explicitTeam = (typeof teamObj === 'string' ? teamObj : teamObj?.name)?.trim()
  const specificExplicitTeam =
    explicitTeam && !isGenericTeamLabel(explicitTeam) ? explicitTeam : undefined
  const team = specificExplicitTeam || leadingTeam || explicitTeam || 'Exco'

  const rawTeams = Array.isArray(worker.teams) ? worker.teams : []
  const teams = rawTeams
    .map((t) => (typeof t === 'string' ? t : (t as { name?: string } | null)?.name)?.trim())
    .filter((t): t is string => Boolean(t && t.length > 0))

  return { team, teams, leadingTeam }
}
