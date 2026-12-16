/**
 * Pure normalisation and formatting helpers for the Academic Resources Vault.
 * Safe on both server and client.
 */

import {
  ACADEMIC_LEVELS,
  type AcademicLevel,
} from '@/lib/department-constants'
import {
  RESOURCE_TYPE_CODES,
  RESOURCE_TYPES,
  RESOURCE_SEMESTERS,
  SEMESTER_CODES,
  type ResourceSemester,
  type ResourceType,
} from './types'

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/**
 * Normalise any of "CSC301", "csc 301", "CSC-301", "csc_301" to "CSC 301".
 * Returns null when the value cannot be parsed as a course code.
 */
export function normalizeCourseCode(input: string): string | null {
  const cleaned = String(input || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
  if (!cleaned) return null

  const compact = cleaned.replace(/\s+/g, '')
  const match = compact.match(/^([A-Z]{2,6})(\d{2,4})$/)
  if (!match) return null
  return `${match[1]} ${match[2]}`
}

export function courseCodeSlug(code: string): string {
  return slugify(code.replace(/\s+/g, '-'))
}

/**
 * Normalise an academic session to "YYYY/YYYY". Accepts "2023/2024",
 * "2023-2024", "2023_2024", "2023 2024" and "20232024". A bare year
 * ("2023") becomes "2023/2024". Returns null when invalid.
 */
export function normalizeSession(input: string): string | null {
  const raw = String(input || '').trim()
  if (!raw) return null

  const joined = raw.match(/^(20\d{2})\s*[/\-_.\s]\s*(20\d{2})$/)
  if (joined) {
    const start = Number(joined[1])
    const end = Number(joined[2])
    if (end === start + 1) return `${start}/${end}`
    return null
  }

  const compact = raw.match(/^(20\d{2})(20\d{2})$/)
  if (compact) {
    const start = Number(compact[1])
    const end = Number(compact[2])
    if (end === start + 1) return `${start}/${end}`
    return null
  }

  const single = raw.match(/^(20\d{2})$/)
  if (single) {
    const start = Number(single[1])
    return `${start}/${start + 1}`
  }

  return null
}

export function normalizeLevel(input: unknown): AcademicLevel | null {
  const value = String(input ?? '').trim()
  if ((ACADEMIC_LEVELS as readonly string[]).includes(value)) return value as AcademicLevel
  if (/^\d00$/.test(value) && (ACADEMIC_LEVELS as readonly string[]).includes(value)) {
    return value as AcademicLevel
  }
  return null
}

export function isResourceType(value: unknown): value is ResourceType {
  return typeof value === 'string' && (RESOURCE_TYPES as readonly string[]).includes(value)
}

export function isResourceSemester(value: unknown): value is ResourceSemester {
  return typeof value === 'string' && (RESOURCE_SEMESTERS as readonly string[]).includes(value)
}

/** "2023/2024|CSC 301" — stable ordering key for the catalogue. */
export function buildSortKey(session: string, code: string): string {
  return `${session}|${code}`
}

export function composeResourceTitle({
  code,
  resourceType,
  session,
}: {
  code: string
  resourceType: ResourceType | string
  session: string
}): string {
  const label =
    resourceType === 'Past Question'
      ? 'Past Questions'
      : resourceType === 'Marking Scheme'
        ? 'Marking Scheme'
        : String(resourceType)
  return `${code} ${label} — ${session}`
}

/** 1,284,096 -> "1.2 MB" */
export function formatBytes(bytes?: number | null): string {
  if (bytes == null || Number.isNaN(Number(bytes))) return 'PDF'
  const value = Number(bytes)
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${Math.round(value / 1024)} KB`
  return `${(value / (1024 * 1024)).toFixed(1)} MB`
}

export function semesterCode(semester: ResourceSemester): 'F' | 'S' | 'B' {
  return SEMESTER_CODES[semester]
}

export function resourceTypeCode(type: ResourceType | string): string {
  return RESOURCE_TYPE_CODES[type as ResourceType] ?? 'OT'
}

/**
 * Student-friendly download filename:
 * CSC301_2023-2024_First-Semester_Past-Questions.pdf
 */
export function paperFileName({
  code,
  session,
  semester,
  resourceType,
  label,
  index = 0,
}: {
  code: string
  session: string
  semester: ResourceSemester
  resourceType: ResourceType | string
  label?: string
  index?: number
}): string {
  const compactCode = code.replace(/[^A-Za-z0-9]/g, '').toUpperCase()
  const sessionPart = session.replace('/', '-')
  const semPart = semester === 'Both' ? 'Both-Semesters' : `${semester}-Semester`
  const typePart = String(resourceType).replace(/[^A-Za-z0-9]+/g, '-')
  const labelSlug = label ? slugify(label).slice(0, 32) : ''
  const suffix = labelSlug && index > 0 ? `_${labelSlug}` : index > 0 ? `_${index + 1}` : ''
  return `${compactCode}_${sessionPart}_${semPart}_${typePart}${suffix}.pdf`
}

export interface InferredFileMetadata {
  code: string | null
  session: string | null
  semester: ResourceSemester | null
  resourceType: ResourceType | null
}

/**
 * Best-effort metadata inference from a filename, e.g.
 * "csc301_2023_s1.pdf" -> CSC 301 · 2023/2024 · First · Past Question.
 * The uploader always confirms before submitting.
 */
export function inferMetadataFromFilename(filename: string): InferredFileMetadata {
  const base = String(filename || '').replace(/\.pdf$/i, '')
  const spaced = base.replace(/[_\-.]+/g, ' ')

  let code: string | null = null
  // Prefer a code that appears as its own token run ("csc301" or "csc 301").
  const tokens = spaced.toUpperCase().split(/\s+/).filter(Boolean)
  for (let i = 0; i < tokens.length; i += 1) {
    const single = tokens[i].match(/^([A-Z]{2,6})(\d{2,4})$/)
    if (single) {
      code = `${single[1]} ${single[2]}`
      break
    }
    if (/^[A-Z]{2,6}$/.test(tokens[i]) && tokens[i + 1] && /^\d{2,4}$/.test(tokens[i + 1])) {
      code = `${tokens[i]} ${tokens[i + 1]}`
      break
    }
  }
  if (!code) {
    const anywhere = spaced.match(/([A-Za-z]{2,6})[\s_-]?(\d{2,4})/)
    if (anywhere) code = normalizeCourseCode(`${anywhere[1]}${anywhere[2]}`)
  }

  let session: string | null = null
  const pair = base.match(/(20\d{2})\s*[/\-_.]?\s*(20\d{2})/)
  if (pair) session = normalizeSession(`${pair[1]}/${pair[2]}`)
  if (!session) {
    const single = base.match(/(20\d{2})/)
    if (single) session = normalizeSession(single[1])
  }

  let semester: ResourceSemester | null = null
  const lower = base.toLowerCase()
  if (/(^|[^a-z])(s2|sem\s*2|second|2nd)([^a-z]|$)/.test(lower)) semester = 'Second'
  else if (/(^|[^a-z])(s1|sem\s*1|first|1st)([^a-z]|$)/.test(lower)) semester = 'First'

  let resourceType: ResourceType = 'Past Question'
  if (/marking|scheme|solution/.test(lower)) resourceType = 'Marking Scheme'
  else if (/outline|syllabus/.test(lower)) resourceType = 'Course Outline'
  else if (/handout|note/.test(lower)) resourceType = 'Handout'
  else if (/textbook|manual/.test(lower)) resourceType = 'Textbook'

  return { code, session, semester, resourceType }
}

/** Sort sessions newest first ("2024/2025" before "2023/2024"). */
export function sortSessionsDesc(sessions: Iterable<string>): string[] {
  return Array.from(new Set(sessions)).sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))
}

export function sessionRange(sessions: string[]): string | null {
  if (sessions.length === 0) return null
  const sorted = sortSessionsDesc(sessions)
  if (sorted.length === 1) return sorted[0]
  return `${sorted[sorted.length - 1]} – ${sorted[0]}`
}
