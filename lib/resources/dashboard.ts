/**
 * Server-side dashboard reads for the Academic Vault tab.
 * Not cached: the dashboard is per-request and must show edits immediately.
 */

import 'server-only'

import { sanityPrivateClient } from '@/lib/sanity'
import {
  DASHBOARD_COURSES_QUERY,
  DASHBOARD_RESOURCES_QUERY,
  DASHBOARD_UPLOAD_BATCHES_QUERY,
} from './queries'
import { FALLBACK_FACULTIES } from './taxonomy'
import type {
  DashboardResourceRecord,
  FacultyDoc,
  ResourceSemester,
  ResourceStatus,
  ResourceType,
} from './types'

export interface DashboardCourseRecord {
  _id: string
  code: string
  title: string
  slug: string
  level: string
  units?: number
  isActive: boolean
  departmentId: string
  departmentName: string
  departmentSlug: string
  facultySlug: string | null
}

export interface DashboardBatchRecord {
  _id: string
  label: string
  uploadedByName?: string
  fileCount: number
  successCount: number
  failureCount: number
  createdAt?: string
  _createdAt?: string
}

export async function getDashboardResources(): Promise<DashboardResourceRecord[]> {
  try {
    const rows = await sanityPrivateClient.fetch<DashboardResourceRecord[]>(DASHBOARD_RESOURCES_QUERY)
    return Array.isArray(rows) ? rows.map(normalizeResource) : []
  } catch (error) {
    console.error('[vault-dashboard] Failed to fetch resources:', error)
    return []
  }
}

function normalizeResource(row: DashboardResourceRecord): DashboardResourceRecord {
  return {
    ...row,
    status: (row.status || 'draft') as ResourceStatus,
    semester: (row.semester || 'First') as ResourceSemester,
    resourceType: (row.resourceType || 'Past Question') as ResourceType,
    level: row.level || '100',
    papers: Array.isArray(row.papers)
      ? row.papers.filter((p) => p && p.label)
      : [],
  }
}

export async function getDashboardCourses(): Promise<DashboardCourseRecord[]> {
  try {
    const rows = await sanityPrivateClient.fetch<DashboardCourseRecord[]>(DASHBOARD_COURSES_QUERY)
    return Array.isArray(rows)
      ? rows.filter((row) => row && row._id && row.code && row.departmentId)
      : []
  } catch (error) {
    console.error('[vault-dashboard] Failed to fetch courses:', error)
    return []
  }
}

export async function getDashboardBatches(): Promise<DashboardBatchRecord[]> {
  try {
    const rows = await sanityPrivateClient.fetch<DashboardBatchRecord[]>(
      DASHBOARD_UPLOAD_BATCHES_QUERY
    )
    return Array.isArray(rows) ? rows.filter((row) => row && row._id) : []
  } catch (error) {
    console.error('[vault-dashboard] Failed to fetch upload batches:', error)
    return []
  }
}

/** Faculty + department + course options for the upload wizard and taxonomy tab. */
export interface DashboardTaxonomyOptions {
  faculties: Array<{ _id: string; name: string; slug: string; shortName?: string }>
  departments: Array<{
    _id: string
    name: string
    slug: string
    code?: string
    facultySlug: string
  }>
  courses: DashboardCourseRecord[]
}

export async function getDashboardTaxonomy(): Promise<DashboardTaxonomyOptions> {
  const [facultiesRaw, departmentsRaw, courses] = await Promise.all([
    sanityPrivateClient
      .fetch<FacultyDoc[]>(
        `*[_type == "faculty" && coalesce(isActive, true) == true] | order(coalesce(order, 999) asc, name asc){ _id, name, "slug": slug.current, shortName }`
      )
      .catch(() => [] as FacultyDoc[]),
    sanityPrivateClient
      .fetch<
        Array<{
          _id: string
          name: string
          slug: string
          code?: string
          facultyRefId?: string
          faculty?: string
        }>
      >(
        `*[_type == "department" && coalesce(isActive, true) == true] | order(coalesce(order, 999) asc, name asc){ _id, name, "slug": slug.current, code, "facultyRefId": facultyRef._ref, faculty }`
      )
      .catch(() => []),
    getDashboardCourses(),
  ])

  const faculties =
    facultiesRaw.length > 0
      ? facultiesRaw
      : FALLBACK_FACULTIES.map((f) => ({
          _id: f.id,
          name: f.name,
          slug: f.slug,
          shortName: f.shortName,
        }))

  const departments =
    departmentsRaw.length > 0
      ? departmentsRaw.map((dept) => ({
          _id: dept._id,
          name: dept.name,
          slug: dept.slug || dept._id.replace(/^department-/, ''),
          code: dept.code,
          facultySlug:
            (dept.facultyRefId || '').replace(/^drafts\./, '').replace(/^faculty-/, '') ||
            faculties.find(
              (f) =>
                f.name.toLowerCase() === (dept.faculty || '').trim().toLowerCase() ||
                (f.shortName || '').toLowerCase() === (dept.faculty || '').trim().toLowerCase()
            )?.slug ||
            '',
        }))
      : []

  return {
    faculties: faculties.map((f) => ({
      _id: f._id,
      name: f.name,
      slug: f.slug,
      shortName: f.shortName,
    })),
    departments,
    courses,
  }
}
