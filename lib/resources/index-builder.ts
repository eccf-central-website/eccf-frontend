/**
 * Pure index builder for the client-side vault search.
 *
 * Emits a manifest plus one shard per faculty. Short keys cut payload size;
 * the pre-normalised haystack powers local token matching with no network
 * request per keystroke.
 */

import {
  RESOURCE_TYPES,
  RESOURCE_TYPE_CODES,
  type CatalogResource,
  type VaultIndexEntry,
  type VaultIndexManifest,
  type VaultIndexShard,
  type VaultTree,
} from './types'
import { semesterCode } from './slug'

export function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
}

function haystackFor(resource: CatalogResource): string {
  const codeCompact = resource.code.replace(/\s+/g, '').toLowerCase()
  return normalizeSearchText(
    [
      resource.code,
      codeCompact,
      resource.courseTitle,
      resource.title,
      `${resource.level} level`,
      `${resource.level}l`,
      resource.departmentName,
      resource.facultyName,
      resource.session,
      resource.semester,
      resource.resourceType,
    ].join(' ')
  )
}

export function entryForResource(resource: CatalogResource): VaultIndexEntry {
  const totalBytes = resource.papers.reduce((sum, paper) => sum + (paper.bytes || 0), 0)
  return {
    i: resource._id,
    k: resource.courseSlug,
    c: resource.code.replace(/\s+/g, '').toUpperCase(),
    t: resource.courseTitle,
    d: resource.departmentSlug,
    f: resource.facultySlug,
    l: resource.level,
    s: resource.session,
    m: semesterCode(resource.semester),
    y: RESOURCE_TYPE_CODES[resource.resourceType] || 'OT',
    p: resource.papers.length,
    b: Math.round(totalBytes / 1024),
    h: haystackFor(resource),
  }
}

export function buildVaultIndex(tree: VaultTree): {
  manifest: VaultIndexManifest
  shards: Record<string, VaultIndexShard>
} {
  const shards: Record<string, VaultIndexShard> = {}
  const facultyCounts = new Map<string, number>()
  const deptCounts = new Map<string, number>()
  let total = 0

  for (const faculty of tree.faculties) {
    const entries: VaultIndexEntry[] = []
    for (const department of faculty.departments) {
      for (const course of department.courses) {
        for (const resource of course.resources) {
          entries.push(entryForResource(resource))
          total += 1
          deptCounts.set(`${faculty.slug}|${department.slug}`, (deptCounts.get(`${faculty.slug}|${department.slug}`) || 0) + 1)
        }
      }
    }
    entries.sort((a, b) => (a.s < b.s ? 1 : a.s > b.s ? -1 : a.c.localeCompare(b.c)))
    shards[faculty.slug] = {
      faculty: faculty.slug,
      generatedAt: tree.generatedAt,
      entries,
    }
    facultyCounts.set(faculty.slug, entries.length)
  }

  const manifest: VaultIndexManifest = {
    generatedAt: tree.generatedAt,
    total,
    faculties: tree.faculties.map((faculty) => ({
      slug: faculty.slug,
      name: faculty.name,
      shortName: faculty.shortName,
      count: facultyCounts.get(faculty.slug) || 0,
    })),
    departments: tree.faculties.flatMap((faculty) =>
      faculty.departments.map((department) => ({
        slug: department.slug,
        name: department.name,
        faculty: faculty.slug,
        count: deptCounts.get(`${faculty.slug}|${department.slug}`) || 0,
      }))
    ),
    sessions: tree.sessions,
    levels: tree.levels,
    types: RESOURCE_TYPES.map((label) => ({ code: RESOURCE_TYPE_CODES[label], label })),
    shards: tree.faculties.map((faculty) => faculty.slug),
  }

  return { manifest, shards }
}
