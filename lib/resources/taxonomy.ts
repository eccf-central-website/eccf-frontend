/**
 * Fallback faculty seeds and faculty-resolution helpers. Pure and safe on
 * both client and server. Mirrors the six `faculty-<slug>` seed documents
 * in the Sanity migration script (scripts/migrate-faculty.mjs).
 */

import type { FacultyDoc } from './types'
import { slugify } from './slug'

export interface FallbackFaculty {
  id: string
  name: string
  slug: string
  shortName: string
  order: number
}

export const FALLBACK_FACULTIES: FallbackFaculty[] = [
  {
    id: 'faculty-clinical-sciences',
    name: 'Faculty of Clinical Sciences',
    slug: 'clinical-sciences',
    shortName: 'Clinical Sciences',
    order: 1,
  },
  {
    id: 'faculty-basic-medical-sciences',
    name: 'Faculty of Basic Medical Sciences',
    slug: 'basic-medical-sciences',
    shortName: 'Basic Medical Sciences',
    order: 2,
  },
  {
    id: 'faculty-applied-sciences',
    name: 'Faculty of Applied Sciences',
    slug: 'applied-sciences',
    shortName: 'Applied Sciences',
    order: 3,
  },
  {
    id: 'faculty-engineering',
    name: 'Faculty of Engineering',
    slug: 'engineering',
    shortName: 'Engineering',
    order: 4,
  },
  {
    id: 'faculty-arts-management-social-sciences',
    name: 'Faculty of Arts, Management and Social Sciences',
    slug: 'arts-management-social-sciences',
    shortName: 'Arts, Management & Social Sciences',
    order: 5,
  },
  {
    id: 'faculty-law',
    name: 'Faculty of Law',
    slug: 'law',
    shortName: 'Law',
    order: 6,
  },
]

const FACULTY_BY_NAME = new Map<string, FallbackFaculty>()
for (const faculty of FALLBACK_FACULTIES) {
  FACULTY_BY_NAME.set(faculty.name.toLowerCase(), faculty)
  FACULTY_BY_NAME.set(faculty.shortName.toLowerCase(), faculty)
}

/** Resolve a legacy `department.faculty` string to its seeded faculty slug. */
export function facultySlugForLegacyName(name?: string | null): string | null {
  const value = (name || '').trim().toLowerCase()
  if (!value) return null
  const direct = FACULTY_BY_NAME.get(value)
  if (direct) return direct.slug

  // Tolerate "and"/"&" and punctuation differences.
  const normalised = value.replace(/&/g, 'and').replace(/\s+/g, ' ')
  for (const faculty of FALLBACK_FACULTIES) {
    const candidate = faculty.name.toLowerCase().replace(/&/g, 'and').replace(/\s+/g, ' ')
    const short = faculty.shortName.toLowerCase().replace(/&/g, 'and').replace(/\s+/g, ' ')
    if (normalised === candidate || normalised === short) return faculty.slug
    if (normalised.includes(short)) return faculty.slug
  }
  return null
}

export function facultyDisplayName(slug: string, docs: FacultyDoc[] = []): string {
  const doc = docs.find((f) => f.slug === slug)
  if (doc) return doc.name
  const fallback = FALLBACK_FACULTIES.find((f) => f.slug === slug)
  if (fallback) return fallback.name
  return slug
    .split('-')
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : part))
    .join(' ')
}

export function facultyPath(slug: string): string {
  return `/resources/${slug}`
}

export function departmentPath(facultySlug: string, departmentSlug: string): string {
  return `/resources/${facultySlug}/${departmentSlug}`
}

export function coursePath(facultySlug: string, departmentSlug: string, courseSlug: string): string {
  return `/resources/${facultySlug}/${departmentSlug}/${courseSlug}`
}

export function facultySlugFromName(name: string): string {
  return slugify(name.replace(/^faculty of\s+/i, ''))
}
