/**
 * Shared write helpers for the Academic Vault Server Actions and API routes.
 * Server-only. Never import from a Client Component.
 */

import 'server-only'

import { randomUUID } from 'crypto'
import { revalidatePath, revalidateTag } from 'next/cache'
import { sanityPrivateClient, sanityWriteClient } from '@/lib/sanity'
import type { DashboardSession } from '@/lib/dashboard/auth'
import {
  buildSortKey,
  composeResourceTitle,
  courseCodeSlug,
  isResourceSemester,
  isResourceType,
  normalizeLevel,
  normalizeSession,
  slugify,
} from './slug'
import { facultySlugForLegacyName } from './taxonomy'
import type {
  ResourceDraftInput,
  ResourceSemester,
  ResourceType,
  UploadedPaperInput,
} from './types'

export const MAX_UPLOAD_BYTES = (() => {
  const fromEnv = Number(process.env.RESOURCE_UPLOAD_MAX_BYTES)
  return Number.isFinite(fromEnv) && fromEnv > 0 ? fromEnv : 4 * 1024 * 1024
})()

const ASSET_ID_RE = /^file-[a-zA-Z0-9]+-[a-zA-Z0-9]+$/

export function isSafeAssetId(value: unknown): value is string {
  return typeof value === 'string' && ASSET_ID_RE.test(value)
}

export interface CourseContext {
  courseId: string
  code: string
  title: string
  level: string
  courseSlug: string
  departmentId: string
  departmentSlug: string
  departmentName: string
  facultyId: string
  facultySlug: string
  facultyName: string
}

interface RawCourseContext {
  _id: string
  code?: string
  title?: string
  level?: string
  slug?: string
  department?: {
    _id?: string
    name?: string
    slug?: string
    facultyRefId?: string
    faculty?: string
  } | null
}

/**
 * Resolve a course + its department + its faculty reference for denormalised
 * writes. The department's `facultyRef` is authoritative; the legacy
 * free-text mirror and the seeded `faculty-<slug>` ID convention are the
 * fallback until the migration has run.
 */
export async function resolveCourseContext(courseId: string): Promise<CourseContext | null> {
  if (typeof courseId !== 'string' || !courseId) return null
  const course = await sanityPrivateClient.fetch<RawCourseContext | null>(
    `*[_type == "course" && _id == $id][0]{
      _id, code, title, level, "slug": slug.current,
      "department": department->{ _id, name, "slug": slug.current, "facultyRefId": facultyRef._ref, faculty }
    }`,
    { id: courseId }
  )
  if (!course || !course.department || !course.department._id) return null

  const dept = course.department
  const facultyId =
    (dept.facultyRefId || '').replace(/^drafts\./, '') ||
    (() => {
      const slug = facultySlugForLegacyName(dept.faculty)
      return slug ? `faculty-${slug}` : ''
    })()
  if (!facultyId) return null

  const faculty = await sanityPrivateClient.fetch<{
    _id: string
    name?: string
    slug?: string
  } | null>(
    `*[_type == "faculty" && (_id == $id || _id == "drafts." + $id)][0]{
      _id, name, "slug": slug.current
    }`,
    { id: facultyId }
  )
  if (!faculty) return null

  const oldId = course._id.replace(/^drafts\./, '')
  const departmentSlug = dept.slug || oldId.replace(/^department-/, '')
  return {
    courseId: oldId,
    code: course.code || '',
    title: course.title || course.code || '',
    level: course.level || '100',
    courseSlug: course.slug || courseCodeSlug(course.code || oldId),
    departmentId: dept._id || departmentSlug,
    departmentSlug,
    departmentName: dept.name || departmentSlug,
    facultyId: faculty._id.replace(/^drafts\./, ''),
    facultySlug: faculty.slug || faculty._id.replace(/^drafts\./, '').replace(/^faculty-/, ''),
    facultyName: faculty.name || '',
  }
}

export interface ValidatedDraft {
  course: CourseContext
  session: string
  semester: ResourceSemester
  resourceType: ResourceType
  level: string
  title: string
  description?: string
  tags: string[]
  papers: UploadedPaperInput[]
}

export function validateDraftInput(
  input: ResourceDraftInput,
  course: CourseContext
): { ok: true; value: ValidatedDraft } | { ok: false; error: string } {
  const session = normalizeSession(input.session || '')
  if (!session) return { ok: false, error: 'Use a session like 2023/2024.' }

  if (!isResourceSemester(input.semester)) return { ok: false, error: 'Choose a semester.' }
  if (!isResourceType(input.resourceType)) return { ok: false, error: 'Choose a resource type.' }

  const level = input.level ? normalizeLevel(input.level) : course.level
  if (!level) return { ok: false, error: 'Choose a level between 100 and 600.' }

  const papers = Array.isArray(input.papers) ? input.papers.filter(Boolean) : []
  if (papers.length === 0) return { ok: false, error: 'Upload at least one PDF.' }
  if (papers.length > 20) return { ok: false, error: 'A resource can hold at most 20 PDFs.' }

  const cleanPapers: UploadedPaperInput[] = []
  for (const paper of papers) {
    const label = String(paper.label || '').trim()
    if (label.length < 2) return { ok: false, error: 'Every paper needs a label.' }
    if (!isSafeAssetId(paper.assetId)) {
      return { ok: false, error: `The uploaded file for "${label}" is not a valid Sanity asset.` }
    }
    cleanPapers.push({
      label: label.slice(0, 120),
      assetId: paper.assetId,
      bytes: typeof paper.bytes === 'number' && paper.bytes > 0 ? paper.bytes : undefined,
      sha256: typeof paper.sha256 === 'string' ? paper.sha256.slice(0, 128) : undefined,
      pageCount:
        typeof paper.pageCount === 'number' && paper.pageCount > 0 ? paper.pageCount : undefined,
    })
  }

  const resourceType = input.resourceType
  const title = (input.title || composeResourceTitle({ code: course.code, resourceType, session }))
    .trim()
    .slice(0, 200)
  if (title.length < 3) return { ok: false, error: 'Title must be at least 3 characters.' }

  const tags = Array.isArray(input.tags)
    ? Array.from(
        new Set(
          input.tags
            .map((tag) => String(tag || '').trim())
            .filter((tag) => tag.length > 0)
        )
      )
        .slice(0, 8)
        .map((tag) => tag.slice(0, 40))
    : []

  return {
    ok: true,
    value: {
      course,
      session,
      semester: input.semester,
      resourceType,
      level,
      title,
      description: input.description ? String(input.description).trim().slice(0, 600) : undefined,
      tags,
      papers: cleanPapers,
    },
  }
}

export function workerRef(session: DashboardSession): { _type: 'reference'; _ref: string } | undefined {
  if (!session.id || session.id.startsWith('mock-')) return undefined
  return { _type: 'reference', _ref: session.id }
}

export function buildResourceDocument(
  validated: ValidatedDraft,
  session: DashboardSession,
  status: 'draft' | 'pending_review' = 'draft'
): Record<string, unknown> {
  const { course } = validated
  const uploadedBy = workerRef(session)
  return {
    _type: 'academicResource',
    title: validated.title,
    course: { _type: 'reference', _ref: course.courseId },
    department: { _type: 'reference', _ref: course.departmentId },
    faculty: { _type: 'reference', _ref: course.facultyId },
    level: validated.level,
    session: validated.session,
    semester: validated.semester,
    resourceType: validated.resourceType,
    papers: validated.papers.map((paper) => ({
      _key: `paper-${randomUUID().slice(0, 12)}`,
      _type: 'object',
      label: paper.label,
      file: {
        _type: 'file',
        asset: { _type: 'reference', _ref: paper.assetId },
      },
      bytes: paper.bytes,
      pageCount: paper.pageCount,
      sha256: paper.sha256,
      storageProvider: 'sanity',
      storageKey: paper.assetId,
    })),
    ...(validated.description ? { description: validated.description } : {}),
    ...(validated.tags.length > 0 ? { tags: validated.tags } : {}),
    status,
    downloadCount: 0,
    sortKey: buildSortKey(validated.session, course.code),
    isActive: true,
    uploadedByName: session.name || 'Academic Team',
    ...(uploadedBy ? { uploadedBy } : {}),
  }
}

export async function createResourceInSanity(
  validated: ValidatedDraft,
  session: DashboardSession,
  status: 'draft' | 'pending_review'
): Promise<string> {
  const doc = buildResourceDocument(validated, session, status)
  const created = await sanityWriteClient.create(doc as { _type: string; [key: string]: unknown })
  return created._id
}

/** Invalidate the cached public vault everywhere after a publish/unpublish. */
export function revalidateVaultPaths() {
  revalidateTag('resources')
  revalidatePath('/resources', 'layout')
  revalidatePath('/dashboard/resources')
}

export function courseDocId(departmentSlug: string, code: string): string {
  const codeSlug = courseCodeSlug(code)
  return `course-${slugify(departmentSlug)}-${codeSlug}`
}
