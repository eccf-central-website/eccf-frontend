/**
 * Cached server-side vault catalogue loader.
 *
 * Everything public reads through `getVaultTree()`, which is wrapped in
 * `unstable_cache` with the `resources` tag and a one-hour TTL. Publishing
 * actions and the Sanity webhook call `revalidateTag('resources')`, so the
 * public vault never queries Sanity Content Lake in a visitor's request path.
 */

import 'server-only'

import { unstable_cache } from 'next/cache'
import { sanityCatalogClient } from '@/lib/sanity'
import { FALLBACK_DEPARTMENT_OPTIONS } from '@/lib/department-constants'
import {
  VAULT_CATALOG_QUERY,
  VAULT_COURSES_QUERY,
  VAULT_DEPARTMENTS_QUERY,
  VAULT_FACULTIES_QUERY,
} from './queries'
import { buildVaultTree, type VaultInputs } from './tree'
import { FALLBACK_FACULTIES, facultySlugForLegacyName } from './taxonomy'
import type {
  CatalogResource,
  CourseDoc,
  DepartmentDoc,
  FacultyDoc,
  VaultCourse,
  VaultDepartment,
  VaultFaculty,
  VaultTree,
} from './types'

async function safeFetch<T>(label: string, query: string): Promise<T[]> {
  try {
    const result = await sanityCatalogClient.fetch<T[]>(query)
    return Array.isArray(result) ? result : []
  } catch (error) {
    console.error(`[vault] Failed to fetch ${label} from Sanity:`, error)
    return []
  }
}

async function loadVaultInputs(): Promise<VaultInputs> {
  const [catalog, faculties, departments, courses] = await Promise.all([
    safeFetch<CatalogResource>('catalogue', VAULT_CATALOG_QUERY),
    safeFetch<FacultyDoc>('faculties', VAULT_FACULTIES_QUERY),
    safeFetch<DepartmentDoc>('departments', VAULT_DEPARTMENTS_QUERY),
    safeFetch<CourseDoc>('courses', VAULT_COURSES_QUERY),
  ])

  const cleanCatalog = catalog.filter(
    (r) =>
      r &&
      r._id &&
      r.courseSlug &&
      r.code &&
      r.facultySlug &&
      r.departmentSlug &&
      Array.isArray(r.papers)
  )

  let resolvedFaculties: FacultyDoc[] = faculties.filter((f) => f && f.slug)
  if (resolvedFaculties.length === 0) {
    resolvedFaculties = FALLBACK_FACULTIES.map((f) => ({
      _id: f.id,
      name: f.name,
      slug: f.slug,
      shortName: f.shortName,
      order: f.order,
    }))
  }

  let resolvedDepartments: DepartmentDoc[] = departments.filter((d) => d && d.name)
  if (resolvedDepartments.length === 0) {
    resolvedDepartments = FALLBACK_DEPARTMENT_OPTIONS.map((d) => ({
      _id: d.id,
      name: d.name,
      slug: d.id.replace(/^department-/, ''),
      code: d.code,
      order: d.order,
      faculty: d.faculty,
      facultyRefId: undefined,
    }))
  }

  return {
    catalog: cleanCatalog,
    faculties: resolvedFaculties,
    departments: resolvedDepartments,
    courses: courses.filter((c) => c && c._id && c.departmentId),
  }
}

async function loadVaultTree(): Promise<VaultTree> {
  const inputs = await loadVaultInputs()
  return buildVaultTree(inputs)
}

export const getVaultTree = unstable_cache(
  loadVaultTree,
  ['vault:tree:v1'],
  { revalidate: 3600, tags: ['resources'] }
)

export function resolveFacultyForDepartment(dept: DepartmentDoc): string | null {
  return dept.facultyRefId?.replace(/^faculty-/, '') || facultySlugForLegacyName(dept.faculty) || null
}

/** Look up a faculty node by URL slug. */
export function findFaculty(tree: VaultTree, facultySlug: string): VaultFaculty | undefined {
  return tree.faculties.find((faculty) => faculty.slug === facultySlug)
}

/** Look up a department node by faculty + department URL slugs. */
export function findDepartment(
  tree: VaultTree,
  facultySlug: string,
  departmentSlug: string
): VaultDepartment | undefined {
  return findFaculty(tree, facultySlug)?.departments.find(
    (department) => department.slug === departmentSlug
  )
}

/** Look up a course node by faculty + department + course URL slugs. */
export function findCourse(
  tree: VaultTree,
  facultySlug: string,
  departmentSlug: string,
  courseSlug: string
): VaultCourse | undefined {
  return findDepartment(tree, facultySlug, departmentSlug)?.courses.find(
    (course) => course.slug === courseSlug
  )
}
