/**
 * Academic Resources Vault — bulk upload Server Action (SDD §10.5–10.6).
 *
 * The browser uploads each PDF to `/api/resources/upload` first (asset first,
 * then document). Once every file has an asset ID, it calls this action with
 * the per-file metadata. Everything lands in `pending_review` and one
 * `resourceUploadBatch` audit document records the run.
 */

'use server'

import { revalidatePath } from 'next/cache'
import { authorize } from '@/lib/dashboard/auth'
import type { ActionResult } from '@/lib/dashboard/action-result'
import { sanityWriteClient } from '@/lib/sanity'
import { normalizeLevel, normalizeSession } from '@/lib/resources/slug'
import {
  createResourceInSanity,
  resolveCourseContext,
  validateDraftInput,
  workerRef,
  type CourseContext,
} from '@/lib/resources/write'
import type { ResourceDraftInput } from '@/lib/resources/types'

export interface BulkCreateInput {
  label: string
  departmentId?: string
  level?: string
  session?: string
  items: ResourceDraftInput[]
}

export interface BulkFailure {
  filename: string
  reason: string
}

export interface BulkCreateResult {
  successCount: number
  failureCount: number
  failures: BulkFailure[]
  batchId: string | null
}

export async function bulkCreateResources(
  input: BulkCreateInput
): Promise<ActionResult<BulkCreateResult>> {
  const auth = await authorize('resources:upload')
  if (!auth.ok) return auth
  const { session } = auth

  try {
    const items = Array.isArray(input?.items) ? input.items : []
    if (items.length === 0) {
      return { ok: false, error: 'No files were ready to submit.' }
    }
    if (items.length > 200) {
      return { ok: false, error: 'Submit at most 200 files per batch.' }
    }

    const courseCache = new Map<string, CourseContext | null>()
    const failures: BulkFailure[] = []
    let successCount = 0

    for (const item of items) {
      const fallbackName =
        item.title ||
        [item.session, item.semester, item.resourceType].filter(Boolean).join(' ') ||
        'Untitled file'
      try {
        let course = courseCache.get(item.courseId)
        if (course === undefined) {
          course = await resolveCourseContext(item.courseId)
          courseCache.set(item.courseId, course)
        }
        if (!course) {
          failures.push({ filename: fallbackName, reason: 'Course not found.' })
          continue
        }
        const validated = validateDraftInput(item, course)
        if (!validated.ok) {
          failures.push({ filename: fallbackName, reason: validated.error })
          continue
        }
        await createResourceInSanity(validated.value, session, 'pending_review')
        successCount += 1
      } catch (error) {
        console.error('[resource-bulk-actions] Unexpected item failure:', error)
        failures.push({
          filename: fallbackName,
          reason: 'Could not save this item. Please retry.',
        })
      }
    }

    const batchSession = normalizeSession(input.session || '')
    const batchLevel = input.level ? normalizeLevel(input.level) : null
    const uploadedBy = workerRef(session)
    const batchDoc = {
      _type: 'resourceUploadBatch',
      label: String(input.label || 'Bulk upload').trim().slice(0, 160) || 'Bulk upload',
      fileCount: items.length,
      successCount,
      failureCount: failures.length,
      failures: failures.slice(0, 200).map((failure, index) => ({
        _key: `fail-${index}`,
        _type: 'object',
        filename: failure.filename.slice(0, 200),
        reason: failure.reason.slice(0, 300),
      })),
      createdAt: new Date().toISOString(),
      uploadedByName: session.name || 'Academic Team',
      ...(uploadedBy ? { uploadedBy } : {}),
      ...(input.departmentId
        ? { department: { _type: 'reference', _ref: input.departmentId } }
        : {}),
      ...(batchLevel ? { level: batchLevel } : {}),
      ...(batchSession ? { session: batchSession } : {}),
    }

    let batchId: string | null = null
    try {
      const created = await sanityWriteClient.create(
        batchDoc as unknown as { _type: string; [key: string]: unknown }
      )
      batchId = created._id
    } catch (batchError) {
      // The audit row is secondary — never fail a successful upload because
      // the batch record could not be written.
      console.error('[resource-bulk-actions] Failed to write upload batch record:', batchError)
    }

    revalidatePath('/dashboard/resources')
    return {
      ok: true,
      data: { successCount, failureCount: failures.length, failures, batchId },
    }
  } catch (error) {
    console.error('[resource-bulk-actions] bulkCreateResources failed:', error)
    return { ok: false, error: 'Could not submit the batch. Please try again.' }
  }
}
