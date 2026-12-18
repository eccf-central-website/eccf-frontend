/**
 * Academic Resources Vault Server Actions — single-resource mutations and
 * taxonomy management. Implements SDD §10.6.
 *
 * Every action re-derives the session server-side through `authorize()`;
 * no role or identity is ever trusted from the client.
 */

'use server'

import { revalidatePath, revalidateTag } from 'next/cache'
import { authorize } from '@/lib/dashboard/auth'
import type { ActionResult } from '@/lib/dashboard/action-result'
import { canAccessVault, type AcademicSessionLike } from '@/lib/dashboard/rbac'
import { sanityPrivateClient, sanityWriteClient } from '@/lib/sanity'
import {
  buildSortKey,
  courseCodeSlug,
  isResourceSemester,
  isResourceType,
  normalizeCourseCode,
  normalizeLevel,
  normalizeSession,
} from '@/lib/resources/slug'
import {
  courseDocId,
  createResourceInSanity,
  resolveCourseContext,
  revalidateVaultPaths,
  validateDraftInput,
  workerRef,
} from '@/lib/resources/write'
import type { ResourceDraftInput, ResourceSemester, ResourceType } from '@/lib/resources/types'

interface ExistingResource {
  _id: string
  status?: string
  title?: string
  session?: string
  uploadedBy?: { _ref?: string } | string
  papers?: Array<{
    _key?: string
    _type?: 'object'
    label?: string
    file?: unknown
    bytes?: number
    pageCount?: number
    sha256?: string
    storageProvider?: string
    storageKey?: string
  }>
  courseId?: string
}

async function getExistingResource(id: string): Promise<ExistingResource | null> {
  if (typeof id !== 'string' || !id) return null
  try {
    return await sanityPrivateClient.fetch<ExistingResource | null>(
      `*[_type == "academicResource" && _id == $id][0]{
        _id, status, title, session,
        "uploadedBy": uploadedBy,
        "courseId": course._ref,
        "papers": papers[]{
          _key, _type, label, file, bytes, pageCount, sha256, storageProvider, storageKey
        }
      }`,
      { id }
    )
  } catch {
    return null
  }
}

function uploadedById(resource: ExistingResource): string | undefined {
  if (!resource.uploadedBy) return undefined
  if (typeof resource.uploadedBy === 'string') return resource.uploadedBy
  return resource.uploadedBy._ref
}

function canEditResource(
  session: { id: string },
  resource: ExistingResource,
  canOverride: boolean
): boolean {
  if (canOverride) return true
  const owner = uploadedById(resource)
  return Boolean(owner && owner === session.id)
}

// ---------------------------------------------------------------------------
// Resource lifecycle
// ---------------------------------------------------------------------------

export async function createResourceDraft(
  input: ResourceDraftInput
): Promise<ActionResult<{ id: string }>> {
  const auth = await authorize('resources:upload')
  if (!auth.ok) return auth
  const { session } = auth

  try {
    const course = await resolveCourseContext(input.courseId)
    if (!course) {
      return {
        ok: false,
        error: 'That course could not be found. Pick an existing course or create it first.',
      }
    }
    const validated = validateDraftInput(input, course)
    if (!validated.ok) return { ok: false, error: validated.error }

    const id = await createResourceInSanity(validated.value, session, 'draft')
    revalidatePath('/dashboard/resources')
    return { ok: true, data: { id } }
  } catch (error) {
    console.error('[resource-actions] createResourceDraft failed:', error)
    return { ok: false, error: 'Could not save the resource. Please try again.' }
  }
}

export interface UpdateResourceInput {
  title?: string
  session?: string
  semester?: ResourceSemester
  resourceType?: ResourceType
  level?: string
  description?: string
  tags?: string[]
  paperLabels?: Array<{ _key: string; label: string }>
}

export async function updateResource(
  id: string,
  input: UpdateResourceInput
): Promise<ActionResult<{ id: string }>> {
  const auth = await authorize('resources:upload')
  if (!auth.ok) return auth
  const { session } = auth

  try {
    const existing = await getExistingResource(id)
    if (!existing) return { ok: false, error: 'That resource no longer exists.' }

    const override = canAccessVault(session as unknown as AcademicSessionLike)
    if (!canEditResource(session, existing, override)) {
      return {
        ok: false,
        error: 'Only the uploader or an Academic Team member can edit this resource.',
      }
    }
    if (existing.status === 'archived') {
      return { ok: false, error: 'Restore this archived resource before editing it.' }
    }

    const set: Record<string, unknown> = {}

    if (typeof input.title === 'string') {
      const title = input.title.trim()
      if (title.length < 3) return { ok: false, error: 'Title must be at least 3 characters.' }
      set.title = title.slice(0, 200)
    }
    if (input.session !== undefined) {
      const normalised = normalizeSession(input.session)
      if (!normalised) return { ok: false, error: 'Use a session like 2023/2024.' }
      set.session = normalised
    }
    if (input.semester !== undefined) {
      if (!isResourceSemester(input.semester)) return { ok: false, error: 'Choose a semester.' }
      set.semester = input.semester
    }
    if (input.resourceType !== undefined) {
      if (!isResourceType(input.resourceType)) {
        return { ok: false, error: 'Choose a resource type.' }
      }
      set.resourceType = input.resourceType
    }
    if (input.level !== undefined) {
      const level = normalizeLevel(input.level)
      if (!level) return { ok: false, error: 'Choose a level between 100 and 600.' }
      set.level = level
    }
    if (input.description !== undefined) {
      const description = input.description.trim().slice(0, 600)
      if (description) set.description = description
    }
    if (Array.isArray(input.tags)) {
      set.tags = Array.from(
        new Set(input.tags.map((t) => String(t || '').trim()).filter(Boolean))
      )
        .slice(0, 8)
        .map((tag) => tag.slice(0, 40))
    }

    if (Array.isArray(input.paperLabels) && existing.papers) {
      const labelByKey = new Map(input.paperLabels.map((p) => [p._key, String(p.label || '').trim()]))
      const papers = existing.papers.map((paper) => {
        const key = paper._key || ''
        const label = labelByKey.get(key)
        if (label !== undefined && label.length < 2) {
          throw new Error('INVALID_PAPER_LABEL')
        }
        return {
          ...paper,
          label: label !== undefined ? label.slice(0, 120) : paper.label,
        }
      })
      set.papers = papers
    }

    if (Object.keys(set).length === 0) {
      return { ok: true, data: { id } }
    }

    // Keep sortKey in step when the session changes.
    if (typeof set.session === 'string') {
      const course = existing.courseId ? await resolveCourseContext(existing.courseId) : null
      if (course) set.sortKey = buildSortKey(set.session, course.code)
    }

    try {
      await sanityWriteClient.patch(id).set(set).commit()
    } catch (patchError) {
      if (patchError instanceof Error && patchError.message === 'INVALID_PAPER_LABEL') {
        return { ok: false, error: 'Every paper needs a label of at least 2 characters.' }
      }
      throw patchError
    }

    if (existing.status === 'published') revalidateVaultPaths()
    else revalidatePath('/dashboard/resources')
    return { ok: true, data: { id } }
  } catch (error) {
    console.error('[resource-actions] updateResource failed:', error)
    return { ok: false, error: 'Could not update the resource. Please try again.' }
  }
}

export async function submitForReview(id: string): Promise<ActionResult<{ id: string }>> {
  const auth = await authorize('resources:upload')
  if (!auth.ok) return auth
  const { session } = auth

  try {
    const existing = await getExistingResource(id)
    if (!existing) return { ok: false, error: 'That resource no longer exists.' }
    const override = canAccessVault(session as unknown as AcademicSessionLike)
    if (!canEditResource(session, existing, override)) {
      return {
        ok: false,
        error: 'Only the uploader or an Academic Team member can submit this resource.',
      }
    }
    if (existing.status === 'published') {
      return { ok: false, error: 'This resource is already published.' }
    }
    if (existing.status === 'archived') {
      return { ok: false, error: 'Restore this archived resource before submitting it.' }
    }

    await sanityWriteClient
      .patch(id)
      .set({ status: 'pending_review' })
      .unset(['reviewNotes'])
      .commit()
    revalidatePath('/dashboard/resources')
    return { ok: true, data: { id } }
  } catch (error) {
    console.error('[resource-actions] submitForReview failed:', error)
    return { ok: false, error: 'Could not submit the resource for review. Please try again.' }
  }
}

export async function approveResource(id: string): Promise<ActionResult<{ id: string }>> {
  const auth = await authorize('resources:publish')
  if (!auth.ok) return auth
  const { session } = auth

  try {
    const existing = await getExistingResource(id)
    if (!existing) return { ok: false, error: 'That resource no longer exists.' }
    if (existing.status === 'published') {
      return { ok: false, error: 'This resource is already published.' }
    }
    if (existing.status === 'archived') {
      return { ok: false, error: 'Restore this archived resource before publishing it.' }
    }
    if (!existing.papers || existing.papers.length === 0) {
      return { ok: false, error: 'A resource needs at least one PDF before it can be published.' }
    }

    const now = new Date().toISOString()
    const reviewer = workerRef(session)
    await sanityWriteClient
      .patch(id)
      .set({
        status: 'published',
        publishedAt: now,
        reviewedAt: now,
        reviewedByName: session.name || 'Academic Lead',
        isActive: true,
        ...(reviewer ? { reviewedBy: reviewer } : {}),
      })
      .unset(['reviewNotes'])
      .commit()
    revalidateVaultPaths()
    return { ok: true, data: { id } }
  } catch (error) {
    console.error('[resource-actions] approveResource failed:', error)
    return { ok: false, error: 'Could not publish the resource. Please try again.' }
  }
}

export async function requestChanges(
  id: string,
  note: string
): Promise<ActionResult<{ id: string }>> {
  const auth = await authorize('resources:review')
  if (!auth.ok) return auth
  const { session } = auth

  try {
    const existing = await getExistingResource(id)
    if (!existing) return { ok: false, error: 'That resource no longer exists.' }
    if (existing.status !== 'pending_review') {
      return { ok: false, error: 'Only resources waiting for review can be returned for changes.' }
    }
    const message = String(note || '').trim()
    if (message.length < 3) {
      return { ok: false, error: 'Add a short note so the uploader knows what to change.' }
    }

    const now = new Date().toISOString()
    const reviewer = workerRef(session)
    await sanityWriteClient
      .patch(id)
      .set({
        status: 'draft',
        reviewNotes: message.slice(0, 400),
        reviewedAt: now,
        reviewedByName: session.name || 'Academic Team',
        ...(reviewer ? { reviewedBy: reviewer } : {}),
      })
      .commit()
    revalidatePath('/dashboard/resources')
    return { ok: true, data: { id } }
  } catch (error) {
    console.error('[resource-actions] requestChanges failed:', error)
    return { ok: false, error: 'Could not return the resource for changes. Please try again.' }
  }
}

export async function archiveResource(id: string): Promise<ActionResult<{ id: string }>> {
  const auth = await authorize('resources:delete')
  if (!auth.ok) return auth
  const { session } = auth

  try {
    const existing = await getExistingResource(id)
    if (!existing) return { ok: false, error: 'That resource no longer exists.' }

    const now = new Date().toISOString()
    const reviewer = workerRef(session)
    await sanityWriteClient
      .patch(id)
      .set({
        status: 'archived',
        isActive: false,
        reviewedAt: now,
        reviewedByName: session.name || 'Academic Lead',
        ...(reviewer ? { reviewedBy: reviewer } : {}),
      })
      .commit()
    revalidateVaultPaths()
    return { ok: true, data: { id } }
  } catch (error) {
    console.error('[resource-actions] archiveResource failed:', error)
    return { ok: false, error: 'Could not archive the resource. Please try again.' }
  }
}

export async function restoreResource(id: string): Promise<ActionResult<{ id: string }>> {
  const auth = await authorize('resources:delete')
  if (!auth.ok) return auth

  try {
    const existing = await getExistingResource(id)
    if (!existing) return { ok: false, error: 'That resource no longer exists.' }
    if (existing.status !== 'archived') {
      return { ok: false, error: 'Only archived resources can be restored.' }
    }
    await sanityWriteClient
      .patch(id)
      .set({ status: 'draft', isActive: true })
      .unset(['reviewNotes'])
      .commit()
    revalidatePath('/dashboard/resources')
    return { ok: true, data: { id } }
  } catch (error) {
    console.error('[resource-actions] restoreResource failed:', error)
    return { ok: false, error: 'Could not restore the resource. Please try again.' }
  }
}

// ---------------------------------------------------------------------------
// Taxonomy — courses (Academic Lead / overseers only)
// ---------------------------------------------------------------------------

export interface CreateCourseInput {
  code: string
  title: string
  departmentId: string
  level: string
  units?: number
}

export async function createCourse(
  input: CreateCourseInput
): Promise<ActionResult<{ id: string; slug: string }>> {
  const auth = await authorize('resources:taxonomy')
  if (!auth.ok) return auth

  try {
    const code = normalizeCourseCode(input.code || '')
    if (!code) return { ok: false, error: 'Use a course code like CSC 301.' }
    const title = String(input.title || '').trim()
    if (title.length < 3) return { ok: false, error: 'Course title must be at least 3 characters.' }
    if (title.length > 160) return { ok: false, error: 'Course title is too long.' }
    const level = normalizeLevel(input.level)
    if (!level) return { ok: false, error: 'Choose a level between 100 and 600.' }

    const dept = await sanityPrivateClient.fetch<{
      _id: string
      slug?: string
    } | null>(
      `*[_type == "department" && _id == $id][0]{ _id, "slug": slug.current }`,
      { id: input.departmentId }
    )
    if (!dept) return { ok: false, error: 'Pick a department for this course.' }
    const departmentSlug = dept.slug || dept._id.replace(/^department-/, '')

    const id = courseDocId(departmentSlug, code)
    const existing = await sanityPrivateClient.fetch<string | null>(
      `*[_type == "course" && (_id == $id || _id == "drafts." + $id || (code == $code && department._ref == $dept))][0]._id`,
      { id, code, dept: dept._id }
    )
    if (existing) {
      return { ok: false, error: `${code} already exists in this department.` }
    }

    const slug = courseCodeSlug(code)
    const units =
      typeof input.units === 'number' && Number.isFinite(input.units)
        ? Math.min(12, Math.max(1, Math.round(input.units)))
        : undefined

    await sanityWriteClient.create({
      _id: id,
      _type: 'course',
      code,
      title,
      slug: { _type: 'slug', current: slug },
      department: { _type: 'reference', _ref: dept._id },
      level,
      ...(units ? { units } : {}),
      isActive: true,
    })

    revalidateVaultPaths()
    return { ok: true, data: { id, slug } }
  } catch (error) {
    console.error('[resource-actions] createCourse failed:', error)
    return { ok: false, error: 'Could not create the course. Please try again.' }
  }
}

export interface UpdateCourseInput {
  code?: string
  title?: string
  level?: string
  units?: number
  isActive?: boolean
}

export async function updateCourse(
  id: string,
  input: UpdateCourseInput
): Promise<ActionResult<{ id: string }>> {
  const auth = await authorize('resources:taxonomy')
  if (!auth.ok) return auth

  try {
    const existing = await sanityPrivateClient.fetch<{
      _id: string
      code?: string
      departmentId?: string
    } | null>(
      `*[_type == "course" && _id == $id][0]{ _id, code, "departmentId": department._ref }`,
      { id }
    )
    if (!existing) return { ok: false, error: 'That course no longer exists.' }

    const set: Record<string, unknown> = {}
    let codeChanged: string | null = null

    if (input.code !== undefined) {
      const code = normalizeCourseCode(input.code)
      if (!code) return { ok: false, error: 'Use a course code like CSC 301.' }
      if (code !== existing.code) {
        const clash = await sanityPrivateClient.fetch<string | null>(
          `*[_type == "course" && _id != $id && code == $code && department._ref == $dept][0]._id`,
          { id, code, dept: existing.departmentId }
        )
        if (clash) return { ok: false, error: `${code} already exists in this department.` }
        set.code = code
        codeChanged = code
      }
    }
    if (input.title !== undefined) {
      const title = input.title.trim()
      if (title.length < 3) return { ok: false, error: 'Course title must be at least 3 characters.' }
      set.title = title.slice(0, 160)
    }
    if (input.level !== undefined) {
      const level = normalizeLevel(input.level)
      if (!level) return { ok: false, error: 'Choose a level between 100 and 600.' }
      set.level = level
    }
    if (input.units !== undefined) {
      if (Number.isFinite(input.units)) {
        set.units = Math.min(12, Math.max(1, Math.round(input.units)))
      }
    }
    if (typeof input.isActive === 'boolean') set.isActive = input.isActive

    if (Object.keys(set).length === 0) return { ok: true, data: { id } }

    await sanityWriteClient.patch(id).set(set).commit()

    // Keep the denormalised sort keys on resources in step with a renamed course.
    if (codeChanged) {
      const resources = await sanityPrivateClient.fetch<
        Array<{ _id: string; session?: string }>
      >(
        `*[_type == "academicResource" && course._ref == $id]{ _id, session }`,
        { id }
      )
      for (const resource of resources) {
        if (!resource.session) continue
        await sanityWriteClient
          .patch(resource._id)
          .set({ sortKey: buildSortKey(resource.session, codeChanged) })
          .commit()
          .catch(() => undefined)
      }
    }

    revalidateVaultPaths()
    return { ok: true, data: { id } }
  } catch (error) {
    console.error('[resource-actions] updateCourse failed:', error)
    return { ok: false, error: 'Could not update the course. Please try again.' }
  }
}

/** Manual revalidation entry point for the dashboard refresh button. */
export async function refreshVaultCache(): Promise<ActionResult<{ refreshedAt: string }>> {
  const auth = await authorize('resources:upload')
  if (!auth.ok) return auth
  revalidateTag('resources')
  revalidatePath('/resources', 'layout')
  revalidatePath('/dashboard/resources')
  return { ok: true, data: { refreshedAt: new Date().toISOString() } }
}
