/**
 * Attendance Server Actions — app/actions/attendance-actions.ts
 *
 * Implements Dual Attendance System:
 * 1. Team Meeting Worker Attendance: For Team Leaders to track their workers at unit meetings/rehearsals.
 * 2. General Service Headcount: Fast, frictionless headcount logger strictly for Ushering Team & Admins.
 *
 * Every record can also be corrected after the fact (updateGeneralHeadcountAction /
 * updateTeamAttendanceAction) without changing who originally logged it.
 *
 * - RBAC Layer 2: re-checks 'attendance:create' permission on every invocation
 * - Enforces Ushering / Admin role restriction for General Service Headcounts
 * - Enforces team scoping: team leads can only log worker attendance for their assigned team
 */

'use server'

import { revalidatePath } from 'next/cache'
import {
  createPrivateDocument,
  patchPrivateDocument,
  sanityClient,
  sanityPrivateClient,
} from '@/lib/sanity'
import { authorize } from '@/lib/dashboard/auth'
import { isUsheringTeam } from '@/lib/dashboard/rbac'
import {
  buildLeaderTeamScope,
  matchesWorkerTeam,
  teamNamesEqual,
} from '@/lib/dashboard/worker-team-scope'
import type { ActionResult } from '@/lib/dashboard/action-result'
import { MOCK_ATTENDANCE } from '@/lib/dashboard/mock/data'
import {
  GENERAL_SERVICE_TYPES,
  type GeneralServiceType,
  type ServiceType,
} from '@/lib/dashboard/attendance-constants'

export interface RecordTeamAttendanceInput {
  date: string // YYYY-MM-DD
  meetingTitle?: string
  teamName?: string
  attendeeIds: string[]
  extraCount?: number
  notes?: string
}

export interface RecordGeneralHeadcountInput {
  date: string // YYYY-MM-DD
  serviceType: GeneralServiceType
  meetingTitle?: string
  totalCount: number
  menCount?: number
  womenCount?: number
  staffCount?: number
  staffMenCount?: number
  staffWomenCount?: number
  childrenCount?: number
  firstTimersCount?: number
  notes?: string
}

export interface RecordAttendanceInput {
  date: string // YYYY-MM-DD
  serviceType: ServiceType
  meetingTitle?: string
  teamName?: string
  attendeeIds?: string[]
  extraCount?: number
  totalCount?: number
  menCount?: number
  womenCount?: number
  staffCount?: number
  staffMenCount?: number
  staffWomenCount?: number
  childrenCount?: number
  firstTimersCount?: number
  notes?: string
}

export interface UpdateTeamAttendanceInput extends RecordTeamAttendanceInput {
  id: string
}

export interface UpdateGeneralHeadcountInput extends RecordGeneralHeadcountInput {
  id: string
}

async function resolveTeamReference(
  teamName: string
): Promise<{ _type: 'reference'; _ref: string } | null> {
  const normalized = teamName.trim()
  if (!normalized || normalized === 'General' || normalized === 'Exco') return null

  const existingTeam = await sanityClient.fetch<{ _id: string; name: string } | null>(
    `*[_type == "teamUnit" && lower(name) == lower($name)][0]{ _id, name }`,
    { name: normalized }
  )

  if (existingTeam?._id) {
    return { _type: 'reference', _ref: existingTeam._id }
  }

  return null
}

function isMockEnvironment(): boolean {
  return (
    process.env.DASHBOARD_DATA_SOURCE === 'mock' ||
    (process.env.NODE_ENV !== 'production' && process.env.DASHBOARD_MOCK_AUTH === '1')
  )
}

function isIsoDate(value: string): boolean {
  return Boolean(value) && /^\d{4}-\d{2}-\d{2}$/.test(value)
}

/**
 * Exact normalized team-name match: "Media" matches "Media Team" (same team
 * with or without the " Team" suffix), but never "Drama & Creative Media Team".
 */
function teamMatchesAny(
  recordTeam: string | null | undefined,
  teamNames: string[]
): boolean {
  return teamNames.some((teamName) => teamNamesEqual(recordTeam, teamName))
}

interface AttendanceActionSession {
  role: string
  team?: string
  leadingTeam?: string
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

function optionalNumber(value: number | undefined): number | undefined {
  if (value === undefined || value === null || isNaN(Number(value))) return undefined
  return Math.max(0, Number(value))
}

/** Split values into a Sanity `set` payload and an `unset` list for cleared fields. */
function splitOptionalFields(values: Record<string, unknown>): {
  set: Record<string, unknown>
  unset: string[]
} {
  const set: Record<string, unknown> = {}
  const unset: string[] = []
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) unset.push(key)
    else set[key] = value
  }
  return { set, unset }
}

interface GeneralHeadcountValues {
  date: string
  serviceType: GeneralServiceType
  meetingTitle?: string
  totalCount: number
  menCount?: number
  womenCount?: number
  staffCount?: number
  staffMenCount?: number
  staffWomenCount?: number
  childrenCount?: number
  firstTimersCount?: number
  notes?: string
}

type SanitizeResult<T> = { ok: true; values: T } | { ok: false; error: string }

function sanitizeGeneralHeadcount(
  input: RecordGeneralHeadcountInput
): SanitizeResult<GeneralHeadcountValues> {
  const {
    date,
    serviceType,
    meetingTitle,
    totalCount,
    menCount,
    womenCount,
    staffCount,
    staffMenCount,
    staffWomenCount,
    childrenCount,
    firstTimersCount,
    notes,
  } = input

  if (!isIsoDate(date)) {
    return { ok: false, error: 'Please choose a valid service date (YYYY-MM-DD).' }
  }

  if (!serviceType || !GENERAL_SERVICE_TYPES.includes(serviceType)) {
    return {
      ok: false,
      error: 'Please select a valid service type (e.g. Sunday Service, Wednesday Bible Study).',
    }
  }

  const sanitizedTotal = Number(totalCount)
  if (!sanitizedTotal || isNaN(sanitizedTotal) || sanitizedTotal <= 0) {
    return { ok: false, error: 'Please enter a valid headcount number greater than 0.' }
  }

  const sanitizedMen = optionalNumber(menCount)
  const sanitizedWomen = optionalNumber(womenCount)
  const sanitizedStaffMen = optionalNumber(staffMenCount)
  const sanitizedStaffWomen = optionalNumber(staffWomenCount)
  const computedStaffTotal =
    staffCount !== undefined && staffCount !== null && !isNaN(Number(staffCount))
      ? Math.max(0, Number(staffCount))
      : sanitizedStaffMen !== undefined || sanitizedStaffWomen !== undefined
        ? (sanitizedStaffMen || 0) + (sanitizedStaffWomen || 0)
        : undefined
  const sanitizedChildren = optionalNumber(childrenCount)
  // First-timers is optional: blank means unrecorded, not zero.
  const sanitizedFirstTimers =
    firstTimersCount !== undefined &&
    firstTimersCount !== null &&
    !isNaN(Number(firstTimersCount)) &&
    String(firstTimersCount).trim() !== ''
      ? Math.max(0, Number(firstTimersCount))
      : undefined

  return {
    ok: true,
    values: {
      date,
      serviceType,
      meetingTitle: meetingTitle?.trim() || undefined,
      totalCount: sanitizedTotal,
      menCount: sanitizedMen,
      womenCount: sanitizedWomen,
      staffCount: computedStaffTotal,
      staffMenCount: sanitizedStaffMen,
      staffWomenCount: sanitizedStaffWomen,
      childrenCount: sanitizedChildren,
      firstTimersCount: sanitizedFirstTimers,
      notes: notes?.trim() || undefined,
    },
  }
}

interface TeamAttendanceValues {
  date: string
  meetingTitle?: string
  attendeeIds: string[]
  extraCount: number
  totalCount: number
  notes?: string
}

function sanitizeTeamAttendance(
  input: RecordTeamAttendanceInput
): SanitizeResult<TeamAttendanceValues> {
  const { date, meetingTitle, attendeeIds, extraCount = 0, notes } = input

  if (!isIsoDate(date)) {
    return { ok: false, error: 'Please provide a valid meeting date (YYYY-MM-DD).' }
  }

  if (
    !Array.isArray(attendeeIds) ||
    attendeeIds.length > 500 ||
    attendeeIds.some((id) => typeof id !== 'string' || id.length > 128)
  ) {
    return { ok: false, error: 'The worker attendee list is invalid.' }
  }

  const uniqueAttendeeIds = Array.from(new Set(attendeeIds))
  const sanitizedExtra = Math.max(0, Number(extraCount) || 0)
  const totalCount = uniqueAttendeeIds.length + sanitizedExtra

  if (totalCount === 0) {
    return {
      ok: false,
      error:
        'Cannot record empty meeting attendance. Please tick at least one worker or add guest headcount.',
    }
  }

  return {
    ok: true,
    values: {
      date,
      meetingTitle: meetingTitle?.trim() || undefined,
      attendeeIds: uniqueAttendeeIds,
      extraCount: sanitizedExtra,
      totalCount,
      notes: notes?.trim() || undefined,
    },
  }
}

/** Operational team name(s) a team lead is authorized to manage. */
function leaderTeamNamesFor(session: AttendanceActionSession): string[] {
  if (session.role !== 'team_lead') return []
  const scope = buildLeaderTeamScope(session)
  if (scope.teamNames.length > 0) return scope.teamNames
  const fallback = session.leadingTeam || session.team
  return fallback ? [fallback] : []
}

/** Team leads always record for the team they lead; everyone else uses the request or their team. */
function effectiveTeamFor(
  session: AttendanceActionSession,
  requestedTeam?: string
): string | undefined {
  if (session.role === 'team_lead') {
    return leaderTeamNamesFor(session)[0] || session.leadingTeam || session.team
  }
  return requestedTeam || session.team
}

async function loadAttendanceRecord(
  id: string
): Promise<{ _id: string; serviceType?: string; teamName?: string } | null> {
  return sanityPrivateClient.fetch(
    `*[_type == "attendanceLedger" && _id == $id][0]{
      _id,
      serviceType,
      "teamName": coalesce(team->name, team)
    }`,
    { id }
  )
}

interface AttendeeVerificationDoc {
  _id: string
  hall?: string
  team?: string | null
  teamsDeref?: Array<string | null> | null
  teamsRaw?: Array<unknown> | null
  memberships?: Array<{
    status?: string | null
    team?: string | null
    teamName?: string | null
  }> | null
}

function workerVerificationTeamNames(worker: AttendeeVerificationDoc): string[] {
  return [
    worker.team,
    ...(worker.teamsDeref || []),
    ...(worker.teamsRaw || []).filter(
      (team): team is string => typeof team === 'string'
    ),
    ...(worker.memberships || [])
      .filter((membership) => (membership.status || 'verified') !== 'rejected')
      .flatMap((membership) => [membership.team, membership.teamName]),
  ].filter((team): team is string => Boolean(team && team.trim()))
}

async function verifyAttendees(
  session: AttendanceActionSession,
  attendeeIds: string[]
): Promise<
  | { ok: true; attendees: AttendeeVerificationDoc[] }
  | { ok: false; error: string }
> {
  if (attendeeIds.length === 0) return { ok: true, attendees: [] }

  const attendees = await sanityPrivateClient.fetch<AttendeeVerificationDoc[]>(
    `*[_type == "worker" && _id in $ids]{
      _id,
      hall,
      "team": coalesce(team->name, team),
      "teamsDeref": teams[]->name,
      "teamsRaw": teams,
      "memberships": memberships[]{
        status,
        "team": team->name,
        teamName
      }
    }`,
    { ids: attendeeIds }
  )

  if (attendees.length !== attendeeIds.length) {
    return {
      ok: false,
      error: 'Some selected workers could not be verified. Refresh the roster and try again.',
    }
  }

  if (session.role === 'team_lead') {
    const leaderTeams = leaderTeamNamesFor(session)
    if (leaderTeams.length === 0) {
      return {
        ok: false,
        error: 'Your account is not assigned to a team. Contact an administrator.',
      }
    }
    if (
      attendees.some(
        (worker) =>
          !matchesWorkerTeam({ teams: workerVerificationTeamNames(worker) }, leaderTeams)
      )
    ) {
      return {
        ok: false,
        error: 'You can record attendance only for workers in your assigned team.',
      }
    }
  }

  return { ok: true, attendees }
}

function revalidateAttendance() {
  revalidatePath('/dashboard/attendance')
  revalidatePath('/dashboard')
}

/**
 * 1. Record Team Meeting Worker Attendance
 * Used by Team Leaders (Choir, Drama, Outreach, Media, Welfare, Ushering, etc.)
 * Strictly tracks worker attendance at rehearsals, committee gatherings, and unit meetings.
 */
export async function recordTeamAttendanceAction(
  input: RecordTeamAttendanceInput
): Promise<ActionResult<{ id: string }>> {
  const auth = await authorize('attendance:create')
  if (!auth.ok) {
    return { ok: false, error: auth.error }
  }

  const sanitized = sanitizeTeamAttendance(input)
  if (!sanitized.ok) {
    return { ok: false, error: sanitized.error }
  }
  const values = sanitized.values

  const effectiveTeam = effectiveTeamFor(auth.session, input.teamName)

  // Mock data path
  if (isMockEnvironment()) {
    const mockId = `mock-att-team-${Date.now()}`
    MOCK_ATTENDANCE.unshift({
      _id: mockId,
      date: values.date,
      serviceType: 'Team Meeting',
      meetingTitle: values.meetingTitle,
      teamName: effectiveTeam,
      totalCount: values.totalCount,
      attendeeCount: values.attendeeIds.length,
      notes: values.notes,
      loggedBy: {
        _id: auth.session.id,
        fullName: auth.session.name || 'Team Leader',
      },
    })

    revalidateAttendance()
    return { ok: true, data: { id: mockId } }
  }

  try {
    const verified = await verifyAttendees(auth.session, values.attendeeIds)
    if (!verified.ok) {
      return { ok: false, error: verified.error }
    }

    let teamRef: { _type: 'reference'; _ref: string } | null = null
    if (effectiveTeam) {
      teamRef = await resolveTeamReference(effectiveTeam)
      if (!teamRef) {
        return {
          ok: false,
          error: 'The selected team is not available. Refresh the page and try again.',
        }
      }
    }

    const doc = await createPrivateDocument({
      _type: 'attendanceLedger',
      date: values.date,
      serviceType: 'Team Meeting',
      meetingTitle: values.meetingTitle,
      team: teamRef ? { _type: 'reference', _ref: teamRef._ref } : undefined,
      totalCount: values.totalCount,
      notes: values.notes,
      attendees: values.attendeeIds.map((id) => ({
        _type: 'reference',
        _ref: id,
        _key: id,
      })),
      loggedBy: {
        _type: 'reference',
        _ref: auth.session.id.replace(/^drafts\./, ''),
      },
      loggedByName: auth.session.name || 'Fellowship Admin',
    })

    revalidateAttendance()
    return { ok: true, data: { id: doc._id.replace(/^drafts\./, '') } }
  } catch (err) {
    console.error('Failed to create team attendance ledger document:', err)
    return {
      ok: false,
      error: 'Failed to save team attendance record. Please try again or contact the administrator.',
    }
  }
}

/**
 * 2. Record General Service Headcount
 * Strictly for the Ushering Team and Admins!
 * Logs aggregate attendance for Sunday Service, Wednesday Bible Study, Academic Service, etc.
 */
export async function recordGeneralHeadcountAction(
  input: RecordGeneralHeadcountInput
): Promise<ActionResult<{ id: string }>> {
  const auth = await authorize('attendance:create')
  if (!auth.ok) {
    return { ok: false, error: auth.error }
  }

  // Strict Role Context check: Ushering Team or CSGB Admin only
  if (auth.session.role !== 'admin' && !isUsheringTeam(auth.session)) {
    return {
      ok: false,
      error: 'General service headcount logging is restricted to the Ushering Team and Admins.',
    }
  }

  const sanitized = sanitizeGeneralHeadcount(input)
  if (!sanitized.ok) {
    return { ok: false, error: sanitized.error }
  }
  const values = sanitized.values

  // Mock data path
  if (isMockEnvironment()) {
    const mockId = `mock-att-headcount-${Date.now()}`
    MOCK_ATTENDANCE.unshift({
      _id: mockId,
      ...values,
      attendeeCount: 0,
      loggedBy: {
        _id: auth.session.id,
        fullName: auth.session.name || 'Fellowship Admin',
      },
    })

    revalidateAttendance()
    return { ok: true, data: { id: mockId } }
  }

  try {
    const doc = await createPrivateDocument({
      _type: 'attendanceLedger',
      ...values,
      loggedBy: {
        _type: 'reference',
        _ref: auth.session.id.replace(/^drafts\./, ''),
      },
      loggedByName: auth.session.name || 'Fellowship Admin',
    })

    revalidateAttendance()
    return { ok: true, data: { id: doc._id.replace(/^drafts\./, '') } }
  } catch (err) {
    console.error('Failed to create general headcount ledger document:', err)
    return {
      ok: false,
      error: 'Failed to save general service headcount record. Please try again or contact the administrator.',
    }
  }
}

/**
 * 3. Edit a general service headcount.
 * Same Ushering/Admin gate as recording; the original recorder is preserved.
 */
export async function updateGeneralHeadcountAction(
  input: UpdateGeneralHeadcountInput
): Promise<ActionResult<{ id: string }>> {
  const auth = await authorize('attendance:create')
  if (!auth.ok) {
    return { ok: false, error: auth.error }
  }

  if (auth.session.role !== 'admin' && !isUsheringTeam(auth.session)) {
    return {
      ok: false,
      error: 'General service headcount editing is restricted to the Ushering Team and Admins.',
    }
  }

  const id = String(input.id || '').trim()
  if (!id) {
    return { ok: false, error: 'Missing attendance record to update.' }
  }

  const sanitized = sanitizeGeneralHeadcount(input)
  if (!sanitized.ok) {
    return { ok: false, error: sanitized.error }
  }
  const values = sanitized.values

  if (isMockEnvironment()) {
    const existing = MOCK_ATTENDANCE.find((row) => row._id === id)
    if (!existing) {
      return { ok: false, error: 'Attendance record not found. Refresh and try again.' }
    }
    if (existing.serviceType === 'Team Meeting' || existing.serviceType === 'Exco Meeting') {
      return { ok: false, error: 'This is not a general service headcount record.' }
    }

    Object.assign(existing, values)
    revalidateAttendance()
    return { ok: true, data: { id } }
  }

  try {
    const existing = await loadAttendanceRecord(id)
    if (!existing) {
      return { ok: false, error: 'Attendance record not found. Refresh and try again.' }
    }
    if (existing.serviceType === 'Team Meeting' || existing.serviceType === 'Exco Meeting') {
      return { ok: false, error: 'This is not a general service headcount record.' }
    }

    const { set, unset } = splitOptionalFields({ ...values })
    const patch = patchPrivateDocument(id).set(set)
    if (unset.length > 0) patch.unset(unset)
    await patch.commit()

    revalidateAttendance()
    return { ok: true, data: { id } }
  } catch (err) {
    console.error('Failed to update general headcount ledger document:', err)
    return {
      ok: false,
      error: 'Failed to update the headcount record. Please try again or contact the administrator.',
    }
  }
}

/**
 * 4. Edit a team meeting attendance record.
 * Team leads may only edit records for the team they lead.
 */
export async function updateTeamAttendanceAction(
  input: UpdateTeamAttendanceInput
): Promise<ActionResult<{ id: string }>> {
  const auth = await authorize('attendance:create')
  if (!auth.ok) {
    return { ok: false, error: auth.error }
  }

  const id = String(input.id || '').trim()
  if (!id) {
    return { ok: false, error: 'Missing attendance record to update.' }
  }

  const sanitized = sanitizeTeamAttendance(input)
  if (!sanitized.ok) {
    return { ok: false, error: sanitized.error }
  }
  const values = sanitized.values

  const effectiveTeam = effectiveTeamFor(auth.session, input.teamName)

  if (isMockEnvironment()) {
    const existing = MOCK_ATTENDANCE.find((row) => row._id === id)
    if (!existing) {
      return { ok: false, error: 'Attendance record not found. Refresh and try again.' }
    }
    if (existing.serviceType !== 'Team Meeting') {
      return { ok: false, error: 'This is not a team meeting attendance record.' }
    }
    if (
      auth.session.role === 'team_lead' &&
      !teamMatchesAny(existing.teamName, leaderTeamNamesFor(auth.session))
    ) {
      return { ok: false, error: 'You can edit attendance only for your assigned team.' }
    }

    Object.assign(existing, {
      date: values.date,
      meetingTitle: values.meetingTitle,
      teamName: effectiveTeam,
      totalCount: values.totalCount,
      attendeeCount: values.attendeeIds.length,
      notes: values.notes,
    })
    revalidateAttendance()
    return { ok: true, data: { id } }
  }

  try {
    const existing = await loadAttendanceRecord(id)
    if (!existing) {
      return { ok: false, error: 'Attendance record not found. Refresh and try again.' }
    }
    if (existing.serviceType !== 'Team Meeting') {
      return { ok: false, error: 'This is not a team meeting attendance record.' }
    }
    if (
      auth.session.role === 'team_lead' &&
      !teamMatchesAny(existing.teamName, leaderTeamNamesFor(auth.session))
    ) {
      return { ok: false, error: 'You can edit attendance only for your assigned team.' }
    }

    const verified = await verifyAttendees(auth.session, values.attendeeIds)
    if (!verified.ok) {
      return { ok: false, error: verified.error }
    }

    let teamRef: { _type: 'reference'; _ref: string } | null = null
    if (effectiveTeam) {
      teamRef = await resolveTeamReference(effectiveTeam)
      if (!teamRef) {
        return {
          ok: false,
          error: 'The selected team is not available. Refresh the page and try again.',
        }
      }
    }

    const { set, unset } = splitOptionalFields({
      date: values.date,
      serviceType: 'Team Meeting',
      meetingTitle: values.meetingTitle,
      team: teamRef ? { _type: 'reference', _ref: teamRef._ref } : undefined,
      totalCount: values.totalCount,
      notes: values.notes,
    })
    const patch = patchPrivateDocument(id).set({
      ...set,
      attendees: values.attendeeIds.map((attendeeId) => ({
        _type: 'reference',
        _ref: attendeeId,
        _key: attendeeId,
      })),
    })
    if (unset.length > 0) patch.unset(unset)
    await patch.commit()

    revalidateAttendance()
    return { ok: true, data: { id } }
  } catch (err) {
    console.error('Failed to update team attendance ledger document:', err)
    return {
      ok: false,
      error: 'Failed to update the team attendance record. Please try again or contact the administrator.',
    }
  }
}

/**
 * Backward compatibility: legacy recordAttendanceAction
 */
export async function recordAttendanceAction(
  input: RecordAttendanceInput
): Promise<ActionResult<{ id: string }>> {
  if (input.serviceType === 'Team Meeting') {
    return recordTeamAttendanceAction({
      date: input.date,
      meetingTitle: input.meetingTitle,
      teamName: input.teamName,
      attendeeIds: input.attendeeIds || [],
      extraCount: input.extraCount,
      notes: input.notes,
    })
  }

  return recordGeneralHeadcountAction({
    date: input.date,
    serviceType: input.serviceType as GeneralServiceType,
    meetingTitle: input.meetingTitle,
    totalCount: input.totalCount || (input.attendeeIds?.length || 0) + (input.extraCount || 0),
    menCount: input.menCount,
    womenCount: input.womenCount,
    staffCount: input.staffCount,
    staffMenCount: input.staffMenCount,
    staffWomenCount: input.staffWomenCount,
    childrenCount: input.childrenCount,
    firstTimersCount: input.firstTimersCount,
    notes: input.notes,
  })
}
