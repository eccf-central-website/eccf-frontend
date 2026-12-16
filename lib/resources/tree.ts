/**
 * Pure builder that turns the flat published catalogue + taxonomy documents
 * into the faculty → department → course tree the public vault navigates.
 */

import {
  sortSessionsDesc,
} from './slug'
import { FALLBACK_FACULTIES } from './taxonomy'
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

export interface VaultInputs {
  catalog: CatalogResource[]
  faculties: FacultyDoc[]
  departments: DepartmentDoc[]
  courses: CourseDoc[]
}

function emptyCourse(partial: Omit<VaultCourse, 'resources' | 'paperCount' | 'sessions'>): VaultCourse {
  return { ...partial, resources: [], paperCount: 0, sessions: [] }
}

function emptyDepartment(
  partial: Omit<VaultDepartment, 'courses' | 'resourceCount' | 'paperCount' | 'sessions' | 'levelCounts'>
): VaultDepartment {
  return { ...partial, courses: [], resourceCount: 0, paperCount: 0, sessions: [], levelCounts: {} }
}

function emptyFaculty(
  partial: Omit<VaultFaculty, 'departments' | 'resourceCount' | 'paperCount' | 'sessions'>
): VaultFaculty {
  return { ...partial, departments: [], resourceCount: 0, paperCount: 0, sessions: [] }
}

export function buildVaultTree(inputs: VaultInputs): VaultTree {
  const facultyDocs = inputs.faculties.length > 0 ? inputs.faculties : []
  const facultyBySlug = new Map<string, VaultFaculty>()

  const ensureFaculty = (
    slug: string,
    name?: string,
    extras?: { shortName?: string; description?: string; order?: number }
  ): VaultFaculty => {
    const existing = facultyBySlug.get(slug)
    if (existing) {
      if (name && !existing.name) existing.name = name
      return existing
    }
    const doc = facultyDocs.find((f) => f.slug === slug)
    const fallback = FALLBACK_FACULTIES.find((f) => f.slug === slug)
    const faculty = emptyFaculty({
      slug,
      name: doc?.name || fallback?.name || name || slug,
      shortName: doc?.shortName || fallback?.shortName || extras?.shortName,
      description: doc?.description || extras?.description,
      order: doc?.order ?? fallback?.order ?? extras?.order ?? 999,
    })
    facultyBySlug.set(slug, faculty)
    return faculty
  }

  // Seed from Sanity faculty documents first, then fall back to the seeded list
  // when the dataset has not been migrated yet (or is unreachable).
  if (facultyDocs.length > 0) {
    for (const doc of facultyDocs) {
      ensureFaculty(doc.slug, doc.name, {
        shortName: doc.shortName,
        description: doc.description,
        order: doc.order ?? 999,
      })
    }
  } else {
    for (const fallback of FALLBACK_FACULTIES) {
      ensureFaculty(fallback.slug, fallback.name, {
        shortName: fallback.shortName,
        order: fallback.order,
      })
    }
  }

  const departmentByKey = new Map<string, VaultDepartment>()
  const departmentById = new Map<string, VaultDepartment>()
  const facultyByDocId = new Map<string, string>()
  for (const doc of facultyDocs) facultyByDocId.set(doc._id, doc.slug)

  const resolveFacultySlug = (dept: {
    facultyRefId?: string
    faculty?: string
    name?: string
  }): string => {
    if (dept.facultyRefId) {
      const fromDoc = facultyByDocId.get(dept.facultyRefId)
      if (fromDoc) return fromDoc
      const fromId = dept.facultyRefId.replace(/^drafts\./, '').replace(/^faculty-/, '')
      if (fromId && fromId !== dept.facultyRefId) return fromId
    }
    // Legacy free-text mirror, matched against faculty docs by name/shortName.
    const legacy = (dept.faculty || '').trim().toLowerCase()
    if (legacy) {
      for (const doc of facultyDocs) {
        if (
          doc.name.toLowerCase() === legacy ||
          (doc.shortName && doc.shortName.toLowerCase() === legacy) ||
          doc.name.toLowerCase().replace(/&/g, 'and') === legacy.replace(/&/g, 'and')
        ) {
          return doc.slug
        }
      }
      for (const fallback of FALLBACK_FACULTIES) {
        if (
          fallback.name.toLowerCase() === legacy ||
          fallback.shortName.toLowerCase() === legacy
        ) {
          return fallback.slug
        }
      }
    }
    const guessed = (dept.name || dept.faculty || 'other')
    return guessed
      .toLowerCase()
      .replace(/faculty of\s+/i, '')
      .replace(/&/g, 'and')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'other'
  }

  const ensureDepartment = (
    slug: string,
    name: string,
    facultySlug: string,
    extras?: { code?: string; order?: number }
  ): VaultDepartment => {
    const key = `${facultySlug}|${slug}`
    const existing = departmentByKey.get(key)
    if (existing) return existing
    const faculty = ensureFaculty(facultySlug)
    const dept = emptyDepartment({
      slug,
      name,
      code: extras?.code,
      order: extras?.order ?? 999,
      facultySlug,
      facultyName: faculty.name,
    })
    faculty.departments.push(dept)
    departmentByKey.set(key, dept)
    return dept
  }

  for (const dept of inputs.departments) {
    const facultySlug = resolveFacultySlug(dept)
    const faculty = ensureFaculty(facultySlug, undefined, { order: 999 })
    const built = ensureDepartment(dept.slug || dept._id.replace(/^department-/, ''), dept.name, facultySlug, {
      code: dept.code,
      order: dept.order,
    })
    const facultyMatched = facultyBySlug.get(facultySlug)
    if (facultyMatched) built.facultyName = facultyMatched.name
    departmentById.set(dept._id, built)
  }

  // Taxonomy courses attach to their department; resources later fill papers.
  const courseByDeptAndSlug = new Map<string, VaultCourse>()
  const courseBySlug = new Map<string, VaultCourse>()

  type CourseSeed = Pick<VaultCourse, 'slug' | 'code' | 'title' | 'level'> &
    Partial<
      Pick<VaultCourse, 'units' | 'departmentSlug' | 'departmentName' | 'facultySlug' | 'facultyName'>
    >

  const ensureCourse = (dept: VaultDepartment, partial: CourseSeed): VaultCourse => {
    const key = `${dept.facultySlug}|${dept.slug}|${partial.slug}`
    const existing = courseByDeptAndSlug.get(key)
    if (existing) return existing
    const course = emptyCourse({
      ...partial,
      departmentSlug: dept.slug,
      departmentName: dept.name,
      facultySlug: dept.facultySlug,
      facultyName: dept.facultyName,
    })
    dept.courses.push(course)
    courseByDeptAndSlug.set(key, course)
    if (!courseBySlug.has(partial.slug)) courseBySlug.set(partial.slug, course)
    return course
  }

  for (const course of inputs.courses) {
    const dept = departmentById.get(course.departmentId)
    if (!dept) continue
    ensureCourse(dept, {
      slug: course.slug || course._id,
      code: course.code,
      title: course.title,
      level: course.level,
      units: course.units,
    })
  }

  // Attach published resources. A resource whose taxonomy is missing or
  // inactive still appears with a synthetic course/department so no paper
  // is silently hidden.
  for (const resource of inputs.catalog) {
    if (!resource.facultySlug || !resource.departmentSlug || !resource.courseSlug) continue
    const faculty = ensureFaculty(resource.facultySlug, resource.facultyName)
    const dept = ensureDepartment(
      resource.departmentSlug,
      resource.departmentName || resource.departmentSlug,
      faculty.slug
    )
    dept.facultyName = faculty.name
    const course = ensureCourse(dept, {
      slug: resource.courseSlug,
      code: resource.code,
      title: resource.courseTitle || resource.code,
      level: resource.level,
      departmentSlug: dept.slug,
      departmentName: dept.name,
      facultySlug: dept.facultySlug,
      facultyName: dept.facultyName,
    })
    course.resources.push(resource)
  }

  const allSessions = new Set<string>()
  const allLevels = new Set<string>()
  let totalResources = 0
  let totalPapers = 0

  for (const faculty of Array.from(facultyBySlug.values())) {
    faculty.departments.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
    for (const dept of faculty.departments) {
      dept.courses.sort((a, b) => {
        if (a.level !== b.level) return a.level.localeCompare(b.level)
        return a.code.localeCompare(b.code)
      })
      const deptSessions = new Set<string>()
      for (const course of dept.courses) {
        course.resources.sort((a, b) => {
          if (a.session !== b.session) return a.session < b.session ? 1 : -1
          return a.title.localeCompare(b.title)
        })
        course.paperCount = course.resources.reduce((sum, r) => sum + (r.papers?.length || 0), 0)
        course.sessions = sortSessionsDesc(course.resources.map((r) => r.session))
        for (const resource of course.resources) {
          deptSessions.add(resource.session)
          allSessions.add(resource.session)
          allLevels.add(resource.level)
          dept.levelCounts[resource.level] = (dept.levelCounts[resource.level] || 0) + 1
          totalPapers += resource.papers?.length || 0
        }
        dept.resourceCount += course.resources.length
        dept.paperCount += course.paperCount
      }
      dept.sessions = sortSessionsDesc(deptSessions)
      faculty.resourceCount += dept.resourceCount
      faculty.paperCount += dept.paperCount
      for (const session of dept.sessions) faculty.sessions.push(session)
    }
    faculty.sessions = sortSessionsDesc(faculty.sessions)
    totalResources += faculty.resourceCount
  }

  const faculties = Array.from(facultyBySlug.values()).sort(
    (a, b) => a.order - b.order || a.name.localeCompare(b.name)
  )

  return {
    generatedAt: new Date().toISOString(),
    faculties,
    totalResources,
    totalPapers,
    sessions: sortSessionsDesc(allSessions),
    levels: Array.from(allLevels).sort(),
  }
}

export function findFaculty(tree: VaultTree, facultySlug: string): VaultFaculty | undefined {
  return tree.faculties.find((f) => f.slug === facultySlug)
}

export function findDepartment(
  tree: VaultTree,
  facultySlug: string,
  departmentSlug: string
): VaultDepartment | undefined {
  return findFaculty(tree, facultySlug)?.departments.find((d) => d.slug === departmentSlug)
}

export function findCourse(
  tree: VaultTree,
  facultySlug: string,
  departmentSlug: string,
  courseSlug: string
): VaultCourse | undefined {
  return findDepartment(tree, facultySlug, departmentSlug)?.courses.find(
    (c) => c.slug === courseSlug
  )
}
