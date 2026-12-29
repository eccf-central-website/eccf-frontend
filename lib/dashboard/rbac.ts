/**
 * Exco Dashboard RBAC matrix — the single source of truth for who can see
 * which dashboard section and perform which action.
 *
 * Consumed by: the sidebar nav (visibility), each page (`requireSection`),
 * each Server Action (`requirePermission`), and — once auth lands —
 * middleware.ts (route-level guard). Pure data, safe to import anywhere.
 *
 * Matrix approved 2026-10-05 (pending administrator's confirmation):
 *   admin    — everything
 *   hall_rep — overview (people cards), workers (own hall only), attendance,
 *              first-timers, welfare, prayer requests
 *   finance  — overview (finance cards), finance ledger
 */

import type { WorkerRole } from '@/types'
import {
  isMediaPositionTitle,
  isMediaTeamKey,
  isMediaTeamName,
} from './worker-team-scope'

export type DashboardSection =
  | 'overview'
  | 'executives'
  | 'workers'
  | 'attendance'
  | 'finance'
  | 'firstTimers'
  | 'welfare'
  | 'prayerRequests'
  | 'announcements'
  | 'meetingMinutes'
  | 'sermons'
  | 'resources'
  | 'emails'
  | 'settings'

export type DashboardPermission =
  | 'attendance:create'
  | 'finance:create'
  | 'welfare:create'
  | 'welfare:resolve'
  | 'sermons:sync'
  | 'sermons:manage'
  | 'announcements:manage'
  | 'minutes:view'
  | 'resources:upload'
  | 'resources:review'
  | 'resources:publish'
  | 'resources:delete'
  | 'resources:taxonomy'
  | 'minutes:manage'
  | 'workers:delete'
  /** Overview cards that show money totals */
  | 'stats:finance'
  /** Overview cards about people (first-timers, welfare, workers) */
  | 'stats:people'

export const ROLES: readonly WorkerRole[] = ['admin', 'team_lead', 'finance', 'hall_rep']

export const ROLE_LABELS: Record<WorkerRole, string> = {
  admin: 'CSGB Executive',
  team_lead: 'Team Leader',
  finance: 'Finance',
  hall_rep: 'Hall Pastor',
}

export interface LeaderPostContext {
  role: WorkerRole
  excoPosition?: string | null
  leadingTeam?: string | null
  team?: string | null
  teams?: string[] | null
  hall?: string | null
  access?: {
    isPresident?: boolean
    isVP?: boolean
    isVPAdmin?: boolean
    isChaplain?: boolean
    isPrayerCoordinator?: boolean
    isFinance?: boolean
    isCSGB?: boolean
    isMedia?: boolean
    canApproveExecutives?: boolean
    titles?: string[]
    repsHalls?: string[]
  } | null
}

/**
 * Returns a prominent, human-readable ministerial post/office for a dashboard leader
 * (e.g. "Vice President", "President", "General Secretary", "Media Coordinator", "Hall Pastor (Hall 1)").
 * Avoids generic fallbacks like "CSGB Admin" or raw team membership strings.
 */
export function getLeaderPostTitle(context: LeaderPostContext): string {
  // 1. Explicit excoPosition (e.g., "Vice President", "President", "General Secretary", "Media Coordinator")
  const rawPosition = context.excoPosition?.trim()
  if (rawPosition) {
    const leadMatch = rawPosition.match(/^Lead\s*\((.+)\)$/i)
    if (leadMatch) return `${leadMatch[1]} Lead`
    const asstMatch = rawPosition.match(/^Assistant\s+Lead\s*\((.+)\)$/i)
    if (asstMatch) return `Assistant ${asstMatch[1]} Lead`
    return rawPosition
  }

  // 2. If the user's role is admin, prioritize CSGB titles so greeting matches elevated role
  if (context.role === 'admin') {
    if (context.access?.isPresident) return 'President'
    if (context.access?.isVP) return 'Vice President'
    const csgbTitle = context.access?.titles?.find(
      (t) => !t.startsWith('Hall Pastor')
    )
    if (csgbTitle) return csgbTitle
    return 'CSGB Executive'
  }

  // 3. First title from approved positions in access
  if (context.access?.titles && context.access.titles.length > 0) {
    const raw = context.access.titles[0].trim()
    const leadMatch = raw.match(/^Lead\s*\((.+)\)$/i)
    if (leadMatch) return `${leadMatch[1]} Lead`
    const asstMatch = raw.match(/^Assistant\s+Lead\s*\((.+)\)$/i)
    if (asstMatch) return `Assistant ${asstMatch[1]} Lead`
    return raw
  }

  // 3. Specific leadership flags
  if (context.access?.isPresident) return 'President'
  if (context.access?.isVP) return 'Vice President'
  if (context.access?.isPrayerCoordinator) return 'Prayer Coordinator'
  if (context.access?.isChaplain) return 'Fellowship Chaplain'
  if (context.access?.isFinance) return 'Financial Secretary'

  // 4. Role-based fallback with contextual team/hall assignment
  if (context.role === 'team_lead') {
    const teamName = context.leadingTeam || context.team
    return teamName && teamName.toLowerCase() !== 'exco' ? teamName : 'Fellowship Executive'
  }
  if (context.role === 'hall_rep') {
    const hallName = context.hall || context.access?.repsHalls?.[0]
    return hallName ? `Hall Pastor (${hallName})` : 'Hall Pastor'
  }
  if (context.role === 'finance') {
    return 'Financial Secretary'
  }

  return ROLE_LABELS[context.role] || 'Fellowship Executive'
}

/** URL path for each section. Intake paths match revalidatePath() calls in app/actions/intake-actions.ts. */
export const SECTION_PATHS: Record<DashboardSection, string> = {
  overview: '/dashboard',
  executives: '/dashboard/executives',
  workers: '/dashboard/workers',
  attendance: '/dashboard/attendance',
  finance: '/dashboard/finance',
  firstTimers: '/dashboard/first-timers',
  welfare: '/dashboard/welfare',
  prayerRequests: '/dashboard/prayer-requests',
  announcements: '/dashboard/announcements',
  meetingMinutes: '/dashboard/minutes',
  sermons: '/dashboard/sermons',
  resources: '/dashboard/resources',
  emails: '/dashboard/emails',
  settings: '/dashboard/settings',
}

const SECTION_ACCESS: Record<DashboardSection, readonly WorkerRole[]> = {
  overview: ['admin', 'team_lead', 'finance', 'hall_rep'],
  executives: ['admin'],
  workers: ['admin', 'team_lead', 'hall_rep'],
  attendance: ['admin', 'team_lead', 'hall_rep'],
  finance: ['admin', 'finance'],
  firstTimers: ['admin', 'hall_rep'],
  welfare: ['admin'],
  prayerRequests: ['admin'],
  announcements: ['admin', 'team_lead'],
  meetingMinutes: ['admin', 'team_lead', 'finance', 'hall_rep'],
  sermons: ['admin', 'team_lead'],
  // Base grant is admin-only; the Academic Team and Chaplains pass a predicate
  // inside canAccessSection (ADR-005).
  resources: ['admin'],
  // Email copy & branding: CSGB members (see canAccessSection).
  emails: ['admin'],
  // Personal preferences: every signed-in dashboard user has their own
  // Settings page (photo, identity details, theme).
  settings: ['admin', 'team_lead', 'finance', 'hall_rep'],
}

const PERMISSIONS: Record<DashboardPermission, readonly WorkerRole[]> = {
  'attendance:create': ['admin', 'team_lead', 'hall_rep'],
  'finance:create': ['admin', 'finance'],
  'welfare:create': ['admin', 'team_lead'],
  'welfare:resolve': ['admin', 'team_lead'],
  // Sermon desk access is checked with canAccessSermons() (Media leaders,
  // CSGB members, and the Chaplain); these entries remain the role fallback.
  'sermons:sync': ['admin', 'team_lead'],
  'sermons:manage': ['admin', 'team_lead'],
  'announcements:manage': ['admin', 'team_lead'],
  'resources:upload': ['admin'],
  'resources:review': ['admin'],
  'resources:publish': ['admin'],
  'resources:delete': ['admin'],
  'resources:taxonomy': ['admin'],
  'minutes:view': ['admin', 'team_lead', 'finance', 'hall_rep'],
  'minutes:manage': ['admin', 'team_lead'],
  'workers:delete': ['admin'],
  'stats:finance': ['admin', 'finance'],
  'stats:people': ['admin', 'team_lead', 'hall_rep'],
}

export function isChaplainPrivilegeTitle(value?: string | null): boolean {
  const lower = (value || '').toLowerCase().trim()
  if (!lower) return false
  // Hall Pastors are strictly Hall Reps, never Chaplain-privilege leaders
  if (/\bhall\b/.test(lower) && !lower.includes('chaplain')) return false

  return (
    lower.includes('chaplain') ||
    lower.includes('presiding pastor') ||
    lower.includes('senior pastor') ||
    lower.includes('resident pastor') ||
    lower.includes('associate pastor') ||
    lower.includes('founding pastor') ||
    lower.includes('pastor in charge') ||
    lower.includes('pastor to the exco') ||
    lower.includes('grand patron') ||
    /\bpatron\b/.test(lower) ||
    /\bpatroness\b/.test(lower) ||
    /\bmatron\b/.test(lower) ||
    lower.includes('clergy') ||
    lower.includes('spiritual father') ||
    lower.includes('spiritual mother') ||
    lower.includes('spiritual advis') ||
    lower.includes('father in the lord') ||
    lower.includes('mother in the lord')
  )
}

export function isPrayerTeamAdmin(
  session?: {
    role?: WorkerRole
    team?: string
    teams?: string[]
    leadingTeam?: string
    excoPosition?: string
    access?: {
      isCSGB?: boolean
      isPresident?: boolean
      isVP?: boolean
      isPrayerCoordinator?: boolean
      isChaplain?: boolean
      leadsTeamKeys?: string[]
      titles?: string[]
      [key: string]: unknown
    }
  } | null
): boolean {
  if (!session) return false
  if (session.access?.isCSGB || session.access?.isPresident || session.access?.isVP) return true
  if (session.role === 'admin') return true
  if (session.access?.isChaplain || (session as { role?: string }).role === 'chaplain') return true
  if (isChaplainPrivilegeTitle(session.excoPosition)) return true
  const titles = (session.access?.titles as string[] | undefined) || []
  if (titles.some((t) => isChaplainPrivilegeTitle(t))) return true

  const pos = (session.excoPosition || '').toLowerCase()
  if (session.access?.isPrayerCoordinator) return true
  if (session.access?.leadsTeamKeys?.some((k) => Boolean(k && typeof k === 'string' && k.toLowerCase().includes('prayer')))) return true
  const leadingTeam = (session.leadingTeam || '').toLowerCase()
  if (leadingTeam.includes('prayer')) return true
  if (pos.includes('prayer') && (pos.includes('lead') || pos.includes('coordinator') || pos.includes('head') || pos.includes('admin'))) return true

  return isCSGBMember(session)
}

export function isWelfareTeamMember(
  session?: {
    role?: WorkerRole | string
    team?: string | null
    teams?: string[] | null
    leadingTeam?: string | null
    excoPosition?: string | null
    access?: {
      isWelfare?: boolean
      isCSGB?: boolean
      isPresident?: boolean
      isVP?: boolean
      isChaplain?: boolean
      leadsTeamKeys?: string[]
      titles?: string[]
      [key: string]: unknown
    } | null
  } | null
): boolean {
  if (!session) return false
  if (session.access?.isWelfare) return true
  if (session.access?.isCSGB || session.access?.isPresident || session.access?.isVP) return true
  if (session.role === 'admin') return true
  if (session.access?.isChaplain || (session as { role?: string }).role === 'chaplain') return true

  if (isChaplainPrivilegeTitle(session.excoPosition)) return true

  const titles = (session.access?.titles as string[] | undefined) || []
  if (titles.some((t) => isChaplainPrivilegeTitle(t))) return true

  const pos = (session.excoPosition || '').toLowerCase()
  if (session.access?.leadsTeamKeys?.some((k) => Boolean(k && typeof k === 'string' && k.toLowerCase().includes('welfare')))) return true

  const team = (session.team || '').toLowerCase()
  const leadingTeam = (session.leadingTeam || '').toLowerCase()
  const hasWelfareInTeams = session.teams?.some((t) => Boolean(t && typeof t === 'string' && t.toLowerCase().includes('welfare'))) ?? false

  return (
    team.includes('welfare') ||
    leadingTeam.includes('welfare') ||
    pos.includes('welfare') ||
    hasWelfareInTeams
  )
}

export function isCSGBMember(
  session?: {
    role?: string
    team?: string | null
    teams?: string[] | null
    leadingTeam?: string | null
    excoPosition?: string | null
    access?: { isPrayerCoordinator?: boolean; isCSGB?: boolean; isChaplain?: boolean; [key: string]: unknown } | null
  } | null
): boolean {
  if (!session) return false
  if (Boolean(session.access?.isCSGB)) return true
  if (session.access?.isChaplain || session.role === 'chaplain') return true
  if (session.access?.isPrayerCoordinator) return true
  if (session.role === 'admin') return true
  if (isChaplainPrivilegeTitle(session.excoPosition)) return true
  const position = (session.excoPosition || '').toLowerCase()
  const isAssistant = position.includes('assistant') || position.includes('asst')
  if (isAssistant && position.includes('prayer')) return false

  const leadingTeam = (session.leadingTeam || '').toLowerCase()
  const isPrayerLeader =
    (position.includes('prayer coordinator') || position.includes('prayer leader') || leadingTeam.includes('prayer')) &&
    !isAssistant

  return (
    position.includes('president') ||
    position.includes('vice president') ||
    (position.includes('general secretary') && !position.includes('financial')) ||
    isPrayerLeader
  )
}

/**
 * Welfare requests contain a requester's phone number. Only the groups who
 * actually coordinate care may see it: CSGB officers and the Welfare & Medical
 * team. Other roles with welfare section access (e.g. hall reps) still see the
 * request text and status, but not the contact number.
 */
export function canViewWelfareContact(
  session?: {
    role?: WorkerRole
    team?: string
    teams?: string[]
    leadingTeam?: string
    excoPosition?: string
    access?: { isWelfare?: boolean; isCSGB?: boolean; [key: string]: unknown }
  } | null
): boolean {
  if (!session) return false
  return isWelfareTeamMember(session)
}

export function isMediaLeader(
  session?: {
    access?: { isMedia?: boolean; [key: string]: unknown } | null
    role?: string
    team?: string | null
    teams?: string[] | null
    leadingTeam?: string | null
    excoPosition?: string | null
  } | null
): boolean {
  if (!session) return false
  if (session.access && typeof session.access.isMedia === 'boolean') {
    return session.access.isMedia
  }

  return (
    isMediaTeamName(session.leadingTeam) ||
    isMediaTeamName(session.team) ||
    isMediaPositionTitle(session.excoPosition) ||
    (session.teams || []).some(
      (t) => typeof t === 'string' && (isMediaTeamName(t) || isMediaTeamKey(t))
    )
  )
}

/**
 * Structure shared by the Sermons desk predicates. `DashboardSession`,
 * `LeaderPostContext`, and light-weight test fixtures all satisfy it.
 */
export interface SermonDeskSession {
  role?: WorkerRole | string
  team?: string | null
  teams?: string[] | null
  leadingTeam?: string | null
  excoPosition?: string | null
  access?: {
    isMedia?: boolean
    isChaplain?: boolean
    isCSGB?: boolean
    isPrayerCoordinator?: boolean
    [key: string]: unknown
  } | null
}

/**
 * Sermons dashboard access: Media Team leaders plus CSGB members and the
 * Fellowship Chaplain (isCSGBMember treats the Chaplain as CSGB-level).
 */
export function canAccessSermons(session?: SermonDeskSession | null): boolean {
  if (!session) return false
  return isMediaLeader(session) || isCSGBMember(session)
}

/**
 * Shapes accepted by the Academic Vault predicates. `access.positions` comes
 * from WorkerAccess (lib/dashboard/access.ts); typed structurally here to
 * avoid a circular import between access.ts and rbac.ts.
 */
export interface AcademicSessionLike {
  role?: WorkerRole | string
  team?: string | null
  teams?: string[] | null
  leadingTeam?: string | null
  excoPosition?: string | null
  access?: {
    isChaplain?: boolean
    positions?: Array<{
      kind?: string
      status?: string
      rank?: string
      team?: { key?: string; name?: string } | string
      teamKey?: string
      teamName?: string
      office?: string
    }>
    [key: string]: unknown
  } | null
}

function positionTeamKeys(p: NonNullable<NonNullable<AcademicSessionLike['access']>['positions']>[number]): {
  key: string
  name: string
} {
  const teamObj = p.team && typeof p.team === 'object' ? p.team : undefined
  return {
    key: String(teamObj?.key || p.teamKey || '').toLowerCase(),
    name: String(teamObj?.name || p.teamName || (typeof p.team === 'string' ? p.team : '') || '').toLowerCase(),
  }
}

/** Approved Academic Team position (lead or assistant) or an academic-leading team_lead. */
export function isAcademicTeamMember(session?: AcademicSessionLike | null): boolean {
  if (!session) return false
  const positions = session.access?.positions ?? []
  const onAcademicTeam = positions.some((p) => {
    if (p.status !== 'approved') return false
    const { key, name } = positionTeamKeys(p)
    const office = String(p.office || '').toLowerCase()
    return (
      key === 'academic' ||
      key.includes('academic') ||
      name.includes('academic') ||
      (p.kind === 'csgb' && office.includes('academic'))
    )
  })
  if (onAcademicTeam) return true

  const leading = String(session.leadingTeam || '').toLowerCase()
  if (leading.includes('academic')) return true
  const team = String(session.team || '').toLowerCase()
  if (team.includes('academic')) return true
  const teams = session.teams ?? []
  return teams.some((t) => String(t || '').toLowerCase().includes('academic'))
}

/** CSGB executives (`admin`) and Chaplains oversee the vault. */
export function isVaultOverseer(
  session?: AcademicSessionLike | null
): boolean {
  if (!session) return false
  return session.role === 'admin' || Boolean(session.access?.isChaplain)
}

/**
 * Can the session manage the academic vault? Every academic team member —
 * lead or assistant — has full vault access (upload, review, publish, archive
 * and taxonomy), as do overseers. The assistant rank is not a reduced tier.
 */
export function canAccessVault(session?: AcademicSessionLike | null): boolean {
  return isVaultOverseer(session) || isAcademicTeamMember(session)
}

export function isUsheringTeam(
  session?: {
    team?: string | null
    teams?: string[] | null
    leadingTeam?: string | null
    excoPosition?: string | null
  } | null
): boolean {
  if (!session) return false
  const team = (session.team || '').toLowerCase()
  const leadingTeam = (session.leadingTeam || '').toLowerCase()
  const position = (session.excoPosition || '').toLowerCase()
  const hasUsherInTeams = session.teams?.some((t) => Boolean(t && typeof t === 'string' && t.toLowerCase().includes('usher'))) ?? false

  return (
    team.includes('usher') ||
    leadingTeam.includes('usher') ||
    position.includes('usher') ||
    hasUsherInTeams
  )
}

export function isOutreachLeader(
  session?: {
    team?: string | null
    teams?: string[] | null
    excoPosition?: string | null
    leadingTeam?: string | null
  } | null
): boolean {
  if (!session) return false
  const team = (session.team || '').toLowerCase()
  const position = (session.excoPosition || '').toLowerCase()
  const leadingTeam = (session.leadingTeam || '').toLowerCase()
  const hasOutreachInTeams =
    session.teams?.some((t) => {
      if (!t || typeof t !== 'string') return false
      const s = t.toLowerCase()
      return s.includes('outreach') || s.includes('evangelism') || s.includes('follow')
    }) ?? false
  return (
    team.includes('outreach') ||
    team.includes('evangelism') ||
    team.includes('follow') ||
    position.includes('outreach') ||
    position.includes('evangelism') ||
    position.includes('follow') ||
    leadingTeam.includes('outreach') ||
    leadingTeam.includes('evangelism') ||
    leadingTeam.includes('follow') ||
    hasOutreachInTeams
  )
}

/**
 * Who may edit the shared outreach follow-up message. CSGB admins and leaders
 * whose team/position matches Outreach, Evangelism or Follow-up.
 */
export function canManageOutreachMessage(
  session?: {
    role?: WorkerRole | string
    team?: string | null
    teams?: string[] | null
    excoPosition?: string | null
    leadingTeam?: string | null
  } | null
): boolean {
  if (!session) return false
  if (session.role === 'admin') return true
  return isOutreachLeader(session)
}

interface PrivilegedAccessSession {
  role?: WorkerRole | string
  excoPosition?: string | null
  leadingTeam?: string | null
  team?: string | null
  teams?: string[] | null
  access?: {
    isPresident?: boolean
    isVP?: boolean
    isVPAdmin?: boolean
    isChaplain?: boolean
    canApproveExecutives?: boolean
    [key: string]: unknown
  } | null
}

/**
 * Privileged workforce administration (offboarding from the Workers
 * directory) is deliberately narrower than general CSGB membership. Only the
 * President, the VP Admin (Brothers' Coordinator), or a role explicitly
 * granted `canApproveExecutives` may perform it.
 */
export function canManageSettings(session?: PrivilegedAccessSession | null): boolean {
  if (!session) return false
  return Boolean(
    session.access?.isPresident ||
      session.access?.isVPAdmin ||
      session.access?.canApproveExecutives
  )
}

/**
 * Executive appointment management. The explicit `canApproveExecutives`
 * capability is authoritative; VP and Chaplain retain their documented
 * management access. President is included through the capability fallback.
 */
export function canApproveExecutiveAppointments(
  session?: PrivilegedAccessSession | null
): boolean {
  if (!session) return false
  return Boolean(
    session.access?.canApproveExecutives ||
      session.access?.isVP ||
      session.access?.isChaplain
  )
}

export function canDeleteWorkers(
  session?: PrivilegedAccessSession | null
): boolean {
  // Offboarding lives in the Workers directory and follows the same narrow
  // gate instead of every CSGB office.
  return canManageSettings(session)
}

export function canAccessSection(
  role: WorkerRole,
  section: DashboardSection,
  session?: {
    role?: WorkerRole
    team?: string
    teams?: string[]
    excoPosition?: string
    leadingTeam?: string
    access?: {
      isPresident?: boolean
      isVP?: boolean
      isVPAdmin?: boolean
      isChaplain?: boolean
      isPrayerCoordinator?: boolean
      isCSGB?: boolean
      isMedia?: boolean
      canApproveExecutives?: boolean
      [key: string]: unknown
    }
  } | null
): boolean {
  const currentSession = session ? { ...session, role: session.role || role } : { role }

  if (section === 'executives') {
    return (
      role === 'admin' ||
      Boolean(currentSession?.access?.isPresident) ||
      Boolean(currentSession?.access?.isVP) ||
      Boolean(currentSession?.access?.isCSGB) ||
      Boolean(currentSession?.access?.isChaplain) ||
      Boolean(currentSession?.access?.canApproveExecutives)
    )
  }
  if (section === 'announcements') {
    return isCSGBMember(currentSession)
  }
  if (section === 'emails') {
    // Same audience as the Sermons desk: Media Team leaders, CSGB members
    // and the Fellowship Chaplain.
    return canAccessSermons(currentSession)
  }
  if (section === 'sermons') {
    return canAccessSermons(currentSession)
  }
  if (section === 'resources') {
    return canAccessVault(currentSession as unknown as AcademicSessionLike)
  }
  if (section === 'attendance') {
    return role === 'admin' || role === 'team_lead' || role === 'hall_rep'
  }
  if (section === 'firstTimers') {
    if (role === 'admin' || role === 'hall_rep') return true
    if (role === 'team_lead') {
      return isOutreachLeader(currentSession)
    }
    return false
  }
  if (section === 'prayerRequests') {
    return isPrayerTeamAdmin(currentSession)
  }
  if (section === 'welfare') {
    return isWelfareTeamMember(currentSession)
  }
  return SECTION_ACCESS[section].includes(role)
}

export function hasPermission(
  role: WorkerRole,
  permission: DashboardPermission,
  session?: LeaderPostContext | null
): boolean {
  if (permission === 'workers:delete') {
    return session ? canDeleteWorkers(session) : role === 'admin'
  }
  if ((permission === 'welfare:create' || permission === 'welfare:resolve') && session) {
    return isWelfareTeamMember(session as unknown as LeaderPostContext)
  }
  if (permission.startsWith('resources:')) {
    if (!session) return role === 'admin'
    // Leads and assistants both hold every vault permission.
    return canAccessVault(session as unknown as AcademicSessionLike)
  }
  if (permission === 'minutes:manage') {
    return session ? isCSGBMember(session) : role === 'admin'
  }
  if (permission === 'minutes:view') {
    return SECTION_ACCESS.meetingMinutes.includes(role)
  }
  if (permission === 'sermons:sync' || permission === 'sermons:manage') {
    return session ? canAccessSermons(session) : PERMISSIONS[permission].includes(role)
  }
  return PERMISSIONS[permission].includes(role)
}

export function requirePermission(
  role: string,
  permission: DashboardPermission,
  session?: LeaderPostContext | null
): void {
  if (!isWorkerRole(role) || !hasPermission(role, permission, session)) {
    throw new Error(`Permission denied for role ${role} on ${permission}`)
  }
}

/** hall_rep sees only workers from their own hall; other roles see all. */
export function isHallScoped(role: WorkerRole): boolean {
  return role === 'hall_rep'
}

export function isMediaTeam(
  session?: {
    team?: string
    teams?: string[]
    excoPosition?: string
    leadingTeam?: string
  } | null
): boolean {
  if (!session) return false
  return (
    isMediaTeamName(session.team) ||
    isMediaTeamName(session.leadingTeam) ||
    isMediaPositionTitle(session.excoPosition) ||
    (session.teams || []).some(
      (t) => typeof t === 'string' && (isMediaTeamName(t) || isMediaTeamKey(t))
    )
  )
}

/** Team leads see only workers in the operational team(s) they lead. */
export function isRegularTeamLeader(
  session?: {
    role?: WorkerRole | string
    excoPosition?: string | null
    leadingTeam?: string | null
    team?: string | null
    teams?: string[] | null
    access?: {
      isCSGB?: boolean
      isPresident?: boolean
      isVP?: boolean
      isChaplain?: boolean
      isPrayerCoordinator?: boolean
      [key: string]: unknown
    } | null
  } | null
): boolean {
  if (!session) return false
  if (session.role !== 'team_lead') return false
  if (
    session.access?.isCSGB ||
    session.access?.isPresident ||
    session.access?.isVP ||
    session.access?.isChaplain
  ) {
    return false
  }
  if (isCSGBMember(session)) return false
  return true
}

export function isTeamScoped(
  role: WorkerRole,
  session?: {
    team?: string
    teams?: string[]
    excoPosition?: string
    leadingTeam?: string
  } | null
): boolean {
  void session
  // Every team lead — including Media — is scoped to the team they lead.
  return role === 'team_lead'
}

/**
 * Resolve which section a /dashboard pathname belongs to (longest prefix
 * wins), for the route-level guard. Returns null for non-dashboard paths.
 */
export function sectionForPath(pathname: string): DashboardSection | null {
  let match: DashboardSection | null = null
  let matchLength = -1
  for (const [section, path] of Object.entries(SECTION_PATHS) as [DashboardSection, string][]) {
    if ((pathname === path || pathname.startsWith(`${path}/`)) && path.length > matchLength) {
      match = section
      matchLength = path.length
    }
  }
  return match
}

export function isWorkerRole(value: unknown): value is WorkerRole {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value)
}
