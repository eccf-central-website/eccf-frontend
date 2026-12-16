'use client'

import { useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileUp,
  Loader2,
  RotateCcw,
  UploadCloud,
  X,
} from 'lucide-react'
import { Button } from '@/components/dashboard/ui/button'
import { Input } from '@/components/dashboard/ui/input'
import { Label } from '@/components/dashboard/ui/label'
import { RecordSheet } from '@/components/dashboard/ui/record-sheet'
import { StatusBadge } from '@/components/dashboard/ui/status-badge'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/dashboard/ui/card'
import { toastError, toastFromResult, toastSuccess } from '@/lib/dashboard/toast'
import { bulkCreateResources, type BulkCreateResult } from '@/app/actions/resource-bulk-actions'
import { createCourse } from '@/app/actions/resource-actions'
import {
  composeResourceTitle,
  formatBytes,
  inferMetadataFromFilename,
  normalizeCourseCode,
  normalizeLevel,
  normalizeSession,
} from '@/lib/resources/slug'
import {
  RESOURCE_SEMESTERS,
  RESOURCE_TYPES,
  type DashboardResourceRecord,
  type ResourceDraftInput,
  type ResourceSemester,
  type ResourceType,
} from '@/lib/resources/types'
import type { DashboardCourseRecord, DashboardTaxonomyOptions } from '@/lib/resources/dashboard'
import { ACADEMIC_LEVELS } from '@/lib/department-constants'
import { cn } from '@/lib/utils'
import type { VaultCapabilities } from './types'

const MAX_FILES = 200
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024
const CONCURRENCY = 3

type RowStatus = 'ready' | 'blocked' | 'uploading' | 'uploaded' | 'error'

interface UploadRow {
  id: string
  file: File
  filename: string
  size: number
  sha256?: string
  duplicateFile?: boolean
  status: RowStatus
  progress: number
  error?: string
  fieldError?: string
  courseId: string
  level: string
  session: string
  semester: ResourceSemester
  resourceType: ResourceType
  label: string
  inferredCode?: string | null
  assetId?: string
  url?: string
  bytes?: number
  pageCount?: number | null
}

interface UploadApiResponse {
  ok: boolean
  assetId?: string
  url?: string
  bytes?: number
  sha256?: string
  pageCount?: number | null
  duplicate?: boolean
  code?: string
  error?: string
}

const tableFieldClass =
  'h-9 w-full rounded-lg border border-input bg-background px-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60'

function compactCode(code: string): string {
  return code.replace(/[^A-Za-z0-9]/g, '').toUpperCase()
}

async function computeSha256(file: File): Promise<string | undefined> {
  try {
    if (typeof crypto === 'undefined' || !crypto.subtle) return undefined
    const buffer = await file.arrayBuffer()
    const digest = await crypto.subtle.digest('SHA-256', buffer)
    return Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('')
  } catch {
    return undefined
  }
}

function uploadFileWithProgress(
  file: File,
  onProgress: (percent: number) => void
): Promise<UploadApiResponse> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/resources/upload')
    xhr.responseType = 'json'
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.min(99, Math.round((event.loaded / event.total) * 100)))
      }
    }
    xhr.onload = () => {
      const data = xhr.response as UploadApiResponse | null
      if (data && typeof data === 'object') {
        resolve(data)
        return
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve({ ok: false, error: 'Upload failed. Please retry.' })
      } else {
        resolve({ ok: false, error: 'Upload failed. Please retry.' })
      }
    }
    xhr.onerror = () => reject(new Error('Network error while uploading. Check your connection and retry.'))
    xhr.onabort = () => reject(new Error('Upload was cancelled.'))
    const form = new FormData()
    form.append('file', file, file.name)
    xhr.send(form)
  })
}

function downloadFailuresCsv(failures: Array<{ filename: string; reason: string }>) {
  const escapeCell = (value: string) => `"${String(value).replace(/"/g, '""')}"`
  const csv = [
    'filename,reason',
    ...failures.map((failure) => `${escapeCell(failure.filename)},${escapeCell(failure.reason)}`),
  ].join('\r\n')
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `vault-upload-failures-${new Date().toISOString().slice(0, 10)}.csv`
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

export interface UploadTabProps {
  taxonomy: DashboardTaxonomyOptions
  capabilities: VaultCapabilities
  existingResources: DashboardResourceRecord[]
  onRefresh: () => void
}

export default function UploadTab({
  taxonomy,
  capabilities,
  existingResources,
  onRefresh,
}: UploadTabProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragActive, setDragActive] = useState(false)

  // Batch defaults
  const [batchDepartmentId, setBatchDepartmentId] = useState('')
  const [batchLevel, setBatchLevel] = useState('100')
  const [batchSession, setBatchSession] = useState('')
  const [batchSemester, setBatchSemester] = useState<ResourceSemester>('First')
  const [batchType, setBatchType] = useState<ResourceType>('Past Question')
  const [batchLabel, setBatchLabel] = useState('')

  // Create-course-from-upload flow
  const [creatingCourseRowId, setCreatingCourseRowId] = useState<string | null>(null)
  const [newCourseCode, setNewCourseCode] = useState('')
  const [newCourseTitle, setNewCourseTitle] = useState('')
  const [newCourseLevel, setNewCourseLevel] = useState('100')
  const [newCourseUnits, setNewCourseUnits] = useState('')
  const [newCourseDepartmentId, setNewCourseDepartmentId] = useState('')
  const [creatingCourseBusy, setCreatingCourseBusy] = useState(false)

  const [rows, setRows] = useState<UploadRow[]>([])
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<BulkCreateResult | null>(null)

  const existingHashes = useMemo(() => {
    const set = new Set<string>()
    for (const resource of existingResources) {
      for (const paper of resource.papers) {
        if (paper.sha256) set.add(paper.sha256)
      }
    }
    return set
  }, [existingResources])

  const courses = taxonomy.courses
  const visibleCourses = useMemo(
    () =>
      batchDepartmentId
        ? courses.filter((course) => course.departmentId === batchDepartmentId)
        : courses,
    [courses, batchDepartmentId]
  )

  const coursesByDepartment = useMemo(() => {
    const groups = new Map<string, DashboardCourseRecord[]>()
    for (const course of visibleCourses) {
      const key = course.departmentName || 'Courses'
      const list = groups.get(key) || []
      list.push(course)
      groups.set(key, list)
    }
    for (const list of Array.from(groups.values())) {
      list.sort((a, b) => a.code.localeCompare(b.code))
    }
    return Array.from(groups.entries())
  }, [visibleCourses])

  const existingKeys = useMemo(() => {
    const set = new Set<string>()
    for (const resource of existingResources) {
      if (resource.status === 'archived') continue
      set.add(
        `${resource.courseId}|${resource.session}|${resource.semester}|${resource.resourceType}`
      )
    }
    return set
  }, [existingResources])

  function updateRow(id: string, patch: Partial<UploadRow>) {
    setRows((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)))
  }

  function removeRow(id: string) {
    setRows((prev) => prev.filter((row) => row.id !== id))
  }

  async function handleFiles(fileList: File[] | FileList) {
    const incoming = Array.from(fileList)
    if (incoming.length === 0) return

    const room = MAX_FILES - rows.length
    if (room <= 0) {
      toastError(`A batch holds at most ${MAX_FILES} files. Submit this batch first.`)
      return
    }
    let accepted = incoming
    if (incoming.length > room) {
      toastError(`Only ${room} more file(s) fit in this batch (max ${MAX_FILES}).`)
      accepted = incoming.slice(0, room)
    }

    const prepared: UploadRow[] = []
    for (const file of accepted) {
      const inferred = inferMetadataFromFilename(file.name)
      const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
      const codeMatches = inferred.code
        ? courses.filter((course) => compactCode(course.code) === compactCode(inferred.code || ''))
        : []
      const matchedCourse =
        (batchDepartmentId && codeMatches.find((c) => c.departmentId === batchDepartmentId)) ||
        codeMatches[0]
      const row: UploadRow = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        file,
        filename: file.name,
        size: file.size,
        status: 'ready',
        progress: 0,
        courseId: matchedCourse?._id || '',
        level: batchLevel,
        session: inferred.session || batchSession || '',
        semester: inferred.semester || batchSemester,
        resourceType: inferred.resourceType || batchType,
        label: file.name.replace(/\.pdf$/i, '').slice(0, 100) || 'Paper',
        inferredCode: inferred.code,
      }
      if (!isPdf) {
        row.status = 'blocked'
        row.error = 'Only PDF files are accepted.'
      } else if (file.size === 0) {
        row.status = 'blocked'
        row.error = 'File is empty.'
      } else if (file.size > MAX_UPLOAD_BYTES) {
        row.status = 'blocked'
        row.error = `Too large (${formatBytes(file.size)}) — limit is 4 MB per file.`
      } else {
        row.sha256 = await computeSha256(file)
      }
      prepared.push(row)
    }

    setRows((prev) => {
      const known = new Set(existingHashes)
      for (const row of prev) {
        if (row.sha256) known.add(row.sha256)
      }
      for (const row of prepared) {
        if (row.sha256 && known.has(row.sha256)) {
          row.duplicateFile = true
        }
        if (row.sha256) known.add(row.sha256)
      }
      return [...prev, ...prepared]
    })
    setResult(null)
  }

  function applyDefaults() {
    const session = batchSession
    setRows((prev) =>
      prev.map((row) => {
        if (row.status === 'uploaded' || row.status === 'uploading') return row
        return {
          ...row,
          level: batchLevel,
          session: session || row.session,
          semester: batchSemester,
          resourceType: batchType,
          fieldError: undefined,
        }
      })
    )
    toastSuccess('Batch defaults applied to every row.')
  }

  const readyCount = rows.filter((row) => row.status === 'ready').length
  const uploadedCount = rows.filter((row) => row.status === 'uploaded').length
  const failedCount = rows.filter((row) => row.status === 'error').length
  const blockedCount = rows.filter((row) => row.status === 'blocked').length
  const duplicateCount = rows.filter((row) => row.duplicateFile).length

  async function handleUploadAndSubmit() {
    if (submitting) return
    if (!capabilities.canUpload) {
      toastError('You do not have permission to upload resources.')
      return
    }

    const readyRows = rows.filter((row) => row.status === 'ready')
    const alreadyUploaded = rows.filter((row) => row.status === 'uploaded')

    if (readyRows.length === 0 && alreadyUploaded.length === 0) {
      toastError('Add at least one ready PDF before submitting.')
      return
    }

    // Client-side validation for ready rows (server re-validates everything).
    let hasInvalid = false
    for (const row of readyRows) {
      const issue = !row.courseId
        ? 'Choose a course for this file.'
        : !normalizeSession(row.session)
          ? 'Use a session like 2023/2024.'
          : !row.level || !row.semester || !row.resourceType
            ? 'Choose level, semester and type.'
            : ''
      if (issue) {
        hasInvalid = true
        updateRow(row.id, { fieldError: issue })
      }
    }
    if (hasInvalid) {
      toastError('Fix the highlighted rows before uploading.')
      return
    }

    setSubmitting(true)
    setResult(null)

    let successes: Array<UploadRow> = []
    if (readyRows.length > 0) {
      const total = readyRows.length
      let completed = 0
      setBatchProgress({ done: 0, total })
      const queue = [...readyRows]
      successes = []

      const worker = async () => {
        while (queue.length > 0) {
          const row = queue.shift()
          if (!row) break
          updateRow(row.id, { status: 'uploading', progress: 0, error: undefined })
          try {
            const response = await uploadFileWithProgress(row.file, (percent) =>
              updateRow(row.id, { progress: percent })
            )
            if (!response.ok || !response.assetId) {
              throw new Error(response.error || 'Upload failed. Please retry.')
            }
            const readyRow: UploadRow = {
              ...row,
              status: 'uploaded',
              progress: 100,
              assetId: response.assetId,
              url: response.url,
              bytes: typeof response.bytes === 'number' ? response.bytes : row.size,
              pageCount: response.pageCount,
              sha256: response.sha256 || row.sha256,
            }
            successes.push(readyRow)
            updateRow(row.id, {
              status: 'uploaded',
              progress: 100,
              assetId: response.assetId,
              url: response.url,
              bytes: readyRow.bytes,
              pageCount: response.pageCount,
              sha256: readyRow.sha256,
            })
          } catch (error) {
            updateRow(row.id, {
              status: 'error',
              error: error instanceof Error ? error.message : 'Upload failed. Please retry.',
            })
          }
          completed += 1
          setBatchProgress({ done: completed, total })
        }
      }

      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, readyRows.length) }, () => worker())
      )
    }

    const submittedRows = [...alreadyUploaded, ...successes]

    if (submittedRows.length === 0) {
      setSubmitting(false)
      setBatchProgress(null)
      toastError('No files uploaded successfully. Fix the errors and retry.')
      return
    }

    // Group by course + level + session + semester + type → one document per set (ADR-003).
    const groups = new Map<
      string,
      {
        title: string
        course: DashboardCourseRecord
        session: string
        semester: ResourceSemester
        resourceType: ResourceType
        level: string
        rows: UploadRow[]
      }
    >()

    for (const row of submittedRows) {
      const course = courses.find((c) => c._id === row.courseId)
      const session = normalizeSession(row.session)
      if (!course || !session) continue
      const key = `${row.courseId}|${row.level}|${session}|${row.semester}|${row.resourceType}`
      let group = groups.get(key)
      if (!group) {
        group = {
          title: composeResourceTitle({
            code: course.code,
            resourceType: row.resourceType,
            session,
          }),
          course,
          session,
          semester: row.semester,
          resourceType: row.resourceType,
          level: row.level,
          rows: [],
        }
        groups.set(key, group)
      }
      group.rows.push(row)
    }

    if (groups.size === 0) {
      setSubmitting(false)
      setBatchProgress(null)
      toastError('None of the uploads had complete metadata. Fix the rows and retry.')
      return
    }

    const items: ResourceDraftInput[] = Array.from(groups.values()).map((group) => ({
      courseId: group.course._id,
      session: group.session,
      semester: group.semester,
      resourceType: group.resourceType,
      level: group.level,
      title: group.title,
      papers: group.rows.map((row, index) => ({
        label: (row.label || row.filename.replace(/\.pdf$/i, '') || `Paper ${index + 1}`).slice(
          0,
          120
        ),
        assetId: row.assetId || '',
        url: row.url,
        bytes: row.bytes,
        sha256: row.sha256,
        pageCount:
          typeof row.pageCount === 'number' && row.pageCount > 0 ? row.pageCount : undefined,
      })),
    }))

    const defaultLabel = `${
      taxonomy.departments.find((d) => d._id === batchDepartmentId)?.name || 'Vault'
    } — ${batchSession || items[0]?.session || 'bulk intake'}`

    const response = await bulkCreateResources({
      label: (batchLabel.trim() || defaultLabel).slice(0, 160),
      departmentId: batchDepartmentId || undefined,
      level: batchLevel,
      session: batchSession || undefined,
      items,
    })

    setSubmitting(false)
    setBatchProgress(null)

    if (!response.ok) {
      toastError(response.error)
      // Keep uploaded rows so the submit can be retried without re-uploading.
      return
    }

    const data = response.data
    setResult(data)

    const failureByTitle = new Map(data.failures.map((failure) => [failure.filename, failure.reason]))
    const submittedById = new Map(submittedRows.map((row) => [row.id, row]))
    const failedRowReasons = new Map<string, string>()

    for (const group of Array.from(groups.values())) {
      const failureReason = failureByTitle.get(group.title)
      if (failureReason) {
        for (const row of group.rows) failedRowReasons.set(row.id, failureReason)
      }
    }

    setRows((prev) => {
      const next: UploadRow[] = []
      for (const row of prev) {
        if (!submittedById.has(row.id)) {
          next.push(row)
          continue
        }
        const failureReason = failedRowReasons.get(row.id)
        if (failureReason) {
          next.push({
            ...row,
            status: 'ready',
            progress: 0,
            error: failureReason,
          })
        }
      }
      return next
    })

    toastFromResult(response, {
      success: (payload) =>
        payload.failureCount > 0
          ? `${payload.successCount} set(s) submitted for review · ${payload.failureCount} failed.`
          : `${payload.successCount} set(s) submitted for review.`,
    })
    onRefresh()
  }

  async function handleCreateCourse() {
    if (creatingCourseBusy) return
    if (!newCourseDepartmentId) {
      toastError('Please select a department.')
      return
    }
    const code = normalizeCourseCode(newCourseCode)
    if (!code) {
      toastError('Use a course code like CSC 301.')
      return
    }
    const title = newCourseTitle.trim()
    if (title.length < 3) {
      toastError('Course title must be at least 3 characters.')
      return
    }
    const level = normalizeLevel(newCourseLevel)
    if (!level) {
      toastError('Choose a level between 100 and 600.')
      return
    }
    const units =
      newCourseUnits.trim() !== '' ? Number(newCourseUnits) : undefined

    setCreatingCourseBusy(true)
    const result = await createCourse({
      code,
      title,
      departmentId: newCourseDepartmentId,
      level,
      units,
    })
    setCreatingCourseBusy(false)

    if (result.ok && creatingCourseRowId) {
      const newCourseId = result.data.id
      updateRow(creatingCourseRowId, {
        courseId: newCourseId,
        fieldError: undefined,
      })
      setCreatingCourseRowId(null)
      setNewCourseCode('')
      setNewCourseTitle('')
      setNewCourseDepartmentId('')
      setNewCourseUnits('')
            toastSuccess(`Course ${code} created and assigned.`)
    } else if (!result.ok) {
      toastError(result.error)
    }
  }

  return (
    <div className="space-y-5">
      {/* Step 1 — Drop */}
      <Card className="border-0">
        <CardHeader className="space-y-1">
          <CardTitle className="font-sans text-base font-semibold text-foreground">
            Bulk upload past questions
          </CardTitle>
          <CardDescription>
            Everything lands in the review queue as pending review — nothing is public until an
            Academic Lead approves it. PDFs only, 4 MB maximum each, up to {MAX_FILES} files per
            batch.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div
            role="region"
            aria-label="Upload PDFs"
            onDragOver={(event) => {
              event.preventDefault()
              setDragActive(true)
            }}
            onDragLeave={(event) => {
              event.preventDefault()
              setDragActive(false)
            }}
            onDrop={(event) => {
              event.preventDefault()
              setDragActive(false)
              if (event.dataTransfer?.files?.length) {
                void handleFiles(event.dataTransfer.files)
              }
            }}
            className={cn(
              'flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors',
              dragActive
                ? 'border-primary bg-primary/5'
                : 'border-border bg-muted/20 hover:bg-muted/30'
            )}
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
              <FileUp className="h-6 w-6" aria-hidden="true" />
            </span>
            <p className="mt-3 text-base font-semibold text-foreground">
              Drag PDFs here, or browse
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {MAX_FILES} files max · 4 MB per file · PDF only. Course code, session and semester
              are inferred from filenames like <span className="font-mono">csc301_2023_s1.pdf</span>.
            </p>
            <input
              ref={inputRef}
              id="vault-file-input"
              type="file"
              accept="application/pdf,.pdf"
              multiple
              className="sr-only"
              onChange={(event) => {
                if (event.target.files?.length) {
                  void handleFiles(event.target.files)
                }
                event.target.value = ''
              }}
            />
            <Button
              type="button"
              variant="outline"
              className="mt-4 min-h-11"
              onClick={() => inputRef.current?.click()}
            >
              <UploadCloud className="h-4 w-4" aria-hidden="true" />
              Browse PDFs
            </Button>
          </div>

          {/* Step 2 — Batch defaults */}
          <section aria-labelledby="batch-defaults-heading" className="rounded-2xl border border-border/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3
                  id="batch-defaults-heading"
                  className="text-sm font-semibold text-foreground"
                >
                  Batch defaults
                </h3>
                <p className="text-xs text-muted-foreground">
                  Set once, then apply to every row. Individual rows can still be overridden.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-10"
                disabled={rows.length === 0}
                onClick={applyDefaults}
              >
                Apply to all rows
              </Button>
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="batch-department">Department</Label>
                <select
                  id="batch-department"
                  value={batchDepartmentId}
                  onChange={(event) => setBatchDepartmentId(event.target.value)}
                  className={tableFieldClass.replace('h-9', 'h-10')}
                >
                  <option value="">All departments</option>
                  {taxonomy.departments.map((department) => (
                    <option key={department._id} value={department._id}>
                      {department.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="batch-level">Level</Label>
                <select
                  id="batch-level"
                  value={batchLevel}
                  onChange={(event) => setBatchLevel(event.target.value)}
                  className={tableFieldClass.replace('h-9', 'h-10')}
                >
                  {ACADEMIC_LEVELS.map((level) => (
                    <option key={level} value={level}>
                      {level} Level
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="batch-session">Session</Label>
                <Input
                  id="batch-session"
                  value={batchSession}
                  onChange={(event) => setBatchSession(event.target.value)}
                  placeholder="2023/2024"
                  className="h-10"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="batch-semester">Semester</Label>
                <select
                  id="batch-semester"
                  value={batchSemester}
                  onChange={(event) => setBatchSemester(event.target.value as ResourceSemester)}
                  className={tableFieldClass.replace('h-9', 'h-10')}
                >
                  {RESOURCE_SEMESTERS.map((semester) => (
                    <option key={semester} value={semester}>
                      {semester} Semester
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="batch-type">Resource type</Label>
                <select
                  id="batch-type"
                  value={batchType}
                  onChange={(event) => setBatchType(event.target.value as ResourceType)}
                  className={tableFieldClass.replace('h-9', 'h-10')}
                >
                  {RESOURCE_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="batch-label">Batch label (optional)</Label>
                <Input
                  id="batch-label"
                  value={batchLabel}
                  onChange={(event) => setBatchLabel(event.target.value)}
                  placeholder="CSC 300L — 2023/2024 intake"
                  className="h-10"
                  maxLength={160}
                />
              </div>
            </div>
          </section>

          {/* Step 3 — Per-file table */}
          {rows.length > 0 && (
            <section aria-labelledby="upload-rows-heading" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 id="upload-rows-heading" className="text-sm font-semibold text-foreground">
                    Files in this batch ({rows.length})
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {readyCount} ready · {uploadedCount} uploaded · {failedCount} failed ·{' '}
                    {blockedCount} blocked
                    {duplicateCount > 0 ? ` · ${duplicateCount} duplicate` : ''}
                  </p>
                </div>
                {rows.length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="min-h-10"
                    disabled={submitting}
                    onClick={() => {
                      setRows([])
                      setResult(null)
                    }}
                  >
                    Clear batch
                  </Button>
                )}
              </div>

              <div className="overflow-x-auto rounded-2xl border border-border/60">
                <table className="w-full min-w-[1040px] border-collapse text-left text-sm">
                  <caption className="sr-only">
                    Files staged for upload with inferred metadata
                  </caption>
                  <thead>
                    <tr className="border-b border-border/60 bg-muted/40 text-xs font-semibold text-muted-foreground">
                      <th scope="col" className="px-3 py-2.5">File</th>
                      <th scope="col" className="px-3 py-2.5">Course</th>
                      <th scope="col" className="px-3 py-2.5">Session</th>
                      <th scope="col" className="px-3 py-2.5">Semester</th>
                      <th scope="col" className="px-3 py-2.5">Type</th>
                      <th scope="col" className="px-3 py-2.5">Level</th>
                      <th scope="col" className="px-3 py-2.5">Status</th>
                      <th scope="col" className="px-3 py-2.5">
                        <span className="sr-only">Remove</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const locked = row.status === 'uploading' || row.status === 'uploaded'
                      const matchesExisting =
                        row.status === 'ready' &&
                        Boolean(row.courseId) &&
                        Boolean(normalizeSession(row.session)) &&
                        existingKeys.has(
                          `${row.courseId}|${normalizeSession(row.session)}|${row.semester}|${row.resourceType}`
                        )
                      return (
                        <tr
                          key={row.id}
                          className="border-b border-border/40 align-top last:border-0"
                        >
                          <td className="max-w-[220px] px-3 py-3">
                            <p className="truncate text-sm font-medium text-foreground" title={row.filename}>
                              {row.filename}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {formatBytes(row.size)}
                              {row.sha256 ? ` · ${row.sha256.slice(0, 8)}…` : ''}
                            </p>
                            {row.duplicateFile && (
                              <p className="mt-1 inline-flex items-center gap-1 text-xs text-warning-foreground">
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                Identical file already in vault/batch
                              </p>
                            )}
                            {row.inferredCode && !row.courseId && (
                              <p className="mt-1 text-xs text-muted-foreground">
                                Looks like {row.inferredCode} — pick a course or create
                                one below.
                              </p>
                            )}
                          </td>
                          <td className="min-w-[210px] px-3 py-3">
                            <label className="sr-only" htmlFor={`row-course-${row.id}`}>
                              Course for {row.filename}
                            </label>
                            <select
                              id={`row-course-${row.id}`}
                              value={row.courseId}
                              disabled={locked}
                              onChange={(event) => {
                                const value = event.target.value
                                if (value === '__create__') {
                                  event.target.value = ''
                                  setCreatingCourseRowId(row.id)
                                  setNewCourseDepartmentId(
                                    batchDepartmentId ||
                                      taxonomy.departments.find(
                                        (d) => d._id === row.courseId
                                      )?._id ||
                                      ''
                                  )
                                  setNewCourseCode(row.inferredCode || '')
                                  setNewCourseTitle(row.filename.replace(/\.pdf$/i, '').slice(0, 160) || 'New course')
                                  setNewCourseLevel(row.level)
                                  setNewCourseUnits('')
                                                                    return
                                }
                                updateRow(row.id, {
                                  courseId: value,
                                  fieldError: undefined,
                                })
                              }}
                              className={tableFieldClass}
                            >
                              <option value="">Select course…</option>
                              <option value="__create__">+ Create new course…</option>
                              {coursesByDepartment.map(([departmentName, list]) => (
                                <optgroup key={departmentName} label={departmentName}>
                                  {list.map((course) => (
                                    <option key={course._id} value={course._id}>
                                      {course.code} — {course.title}
                                    </option>
                                  ))}
                                </optgroup>
                              ))}
                            </select>
                          </td>
                          <td className="min-w-[120px] px-3 py-3">
                            <label className="sr-only" htmlFor={`row-session-${row.id}`}>
                              Session for {row.filename}
                            </label>
                            <input
                              id={`row-session-${row.id}`}
                              type="text"
                              value={row.session}
                              disabled={locked}
                              placeholder="2023/2024"
                              onChange={(event) =>
                                updateRow(row.id, {
                                  session: event.target.value,
                                  fieldError: undefined,
                                })
                              }
                              className={tableFieldClass}
                            />
                          </td>
                          <td className="min-w-[110px] px-3 py-3">
                            <label className="sr-only" htmlFor={`row-semester-${row.id}`}>
                              Semester for {row.filename}
                            </label>
                            <select
                              id={`row-semester-${row.id}`}
                              value={row.semester}
                              disabled={locked}
                              onChange={(event) =>
                                updateRow(row.id, {
                                  semester: event.target.value as ResourceSemester,
                                  fieldError: undefined,
                                })
                              }
                              className={tableFieldClass}
                            >
                              {RESOURCE_SEMESTERS.map((semester) => (
                                <option key={semester} value={semester}>
                                  {semester}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="min-w-[140px] px-3 py-3">
                            <label className="sr-only" htmlFor={`row-type-${row.id}`}>
                              Resource type for {row.filename}
                            </label>
                            <select
                              id={`row-type-${row.id}`}
                              value={row.resourceType}
                              disabled={locked}
                              onChange={(event) =>
                                updateRow(row.id, {
                                  resourceType: event.target.value as ResourceType,
                                  fieldError: undefined,
                                })
                              }
                              className={tableFieldClass}
                            >
                              {RESOURCE_TYPES.map((type) => (
                                <option key={type} value={type}>
                                  {type}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="min-w-[96px] px-3 py-3">
                            <label className="sr-only" htmlFor={`row-level-${row.id}`}>
                              Level for {row.filename}
                            </label>
                            <select
                              id={`row-level-${row.id}`}
                              value={row.level}
                              disabled={locked}
                              onChange={(event) =>
                                updateRow(row.id, {
                                  level: event.target.value,
                                  fieldError: undefined,
                                })
                              }
                              className={tableFieldClass}
                            >
                              {ACADEMIC_LEVELS.map((level) => (
                                <option key={level} value={level}>
                                  {level}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="min-w-[150px] px-3 py-3">
                            {row.status === 'blocked' && (
                              <StatusBadge variant="destructive" dot>
                                Blocked
                              </StatusBadge>
                            )}
                            {row.status === 'ready' && (
                              <StatusBadge variant="success" dot>
                                Ready
                              </StatusBadge>
                            )}
                            {row.status === 'uploading' && (
                              <div className="space-y-1">
                                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                  Uploading {row.progress}%
                                </span>
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                                  <div
                                    className="h-full rounded-full bg-primary transition-[width]"
                                    style={{ width: `${row.progress}%` }}
                                  />
                                </div>
                              </div>
                            )}
                            {row.status === 'uploaded' && (
                              <StatusBadge variant="primary" dot>
                                Uploaded
                              </StatusBadge>
                            )}
                            {row.status === 'error' && (
                              <StatusBadge variant="destructive" dot>
                                Failed
                              </StatusBadge>
                            )}
                            {row.error && (
                              <p className="mt-1 text-xs text-destructive">{row.error}</p>
                            )}
                            {row.fieldError && (
                              <p className="mt-1 text-xs text-destructive">{row.fieldError}</p>
                            )}
                            {matchesExisting && (
                              <p className="mt-1 text-xs text-warning-foreground">
                                Already in vault for this session/type — will be kept as a
                                separate set.
                              </p>
                            )}
                          </td>
                          <td className="px-3 py-3">
                            <div className="flex flex-col gap-1">
                              {row.status === 'error' && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-9 w-9"
                                  aria-label={`Retry ${row.filename}`}
                                  disabled={submitting}
                                  onClick={() =>
                                    updateRow(row.id, { status: 'ready', error: undefined, progress: 0 })
                                  }
                                >
                                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                                </Button>
                              )}
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-9 w-9"
                                aria-label={`Remove ${row.filename}`}
                                disabled={row.status === 'uploading'}
                                onClick={() => removeRow(row.id)}
                              >
                                <X className="h-4 w-4" aria-hidden="true" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/60 bg-muted/20 px-4 py-3">
                <div className="text-sm text-muted-foreground">
                  {batchProgress ? (
                    <span>
                      Uploading {batchProgress.done} of {batchProgress.total} files…
                    </span>
                  ) : (
                    <span>
                      {readyCount + uploadedCount} file(s) will be uploaded and submitted for
                      review as {readyCount + uploadedCount > 0 ? 'pending' : 'draft'} sets.
                    </span>
                  )}
                  {duplicateCount > 0 && (
                    <span className="block text-xs text-warning-foreground">
                      {duplicateCount} duplicate file(s) flagged — remove them if unintended.
                    </span>
                  )}
                </div>
                <Button
                  type="button"
                  className="min-h-11"
                  disabled={submitting || (readyCount === 0 && uploadedCount === 0)}
                  onClick={() => void handleUploadAndSubmit()}
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <UploadCloud className="h-4 w-4" aria-hidden="true" />
                  )}
                  {submitting
                    ? 'Uploading and submitting…'
                    : uploadedCount > 0 && readyCount === 0
                      ? `Submit ${uploadedCount} uploaded file(s) for review`
                      : `Upload & submit ${readyCount + uploadedCount} file(s) for review`}
                </Button>
              </div>
              {batchProgress && (
                <div className="space-y-1" aria-live="polite">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary transition-[width]"
                      style={{
                        width: `${Math.round((batchProgress.done / Math.max(batchProgress.total, 1)) * 100)}%`,
                      }}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Batch upload progress: {batchProgress.done}/{batchProgress.total}
                  </p>
                </div>
              )}
            </section>
          )}

          {/* Step 4 — Result */}
          {result && (
            <section
              aria-labelledby="upload-result-heading"
              className="rounded-2xl border border-success/30 bg-success/5 p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden="true" />
                  <div>
                    <h3
                      id="upload-result-heading"
                      className="text-sm font-semibold text-foreground"
                    >
                      {result.successCount} set(s) submitted for review
                      {result.failureCount > 0 ? ` · ${result.failureCount} failed` : ''}
                    </h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Everything is pending review. An Academic Lead can approve it from the
                      Review tab, which publishes it to the public vault.
                    </p>
                  </div>
                </div>
                {result.failures.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-10"
                    onClick={() => downloadFailuresCsv(result.failures)}
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    Download failures CSV
                  </Button>
                )}
              </div>
              {result.failures.length > 0 && (
                <ul className="mt-3 space-y-1.5">
                  {result.failures.map((failure, index) => (
                    <li key={`${failure.filename}-${index}`} className="text-xs text-destructive">
                      <span className="font-semibold">{failure.filename}</span> — {failure.reason}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </CardContent>
      </Card>

      {creatingCourseRowId && (
        <RecordSheet
          open
          onOpenChange={(open) => {
            if (!open && !creatingCourseBusy) {
              setCreatingCourseRowId(null)
              setNewCourseCode('')
              setNewCourseTitle('')
              setNewCourseDepartmentId('')
              setNewCourseUnits('')
                          }
          }}
          title="Create new course"
          description="Create a course so this file can be filed against it."
          footer={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                className="min-h-11"
                disabled={creatingCourseBusy || !newCourseDepartmentId}
                onClick={handleCreateCourse}
              >
                {creatingCourseBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : null}
                Create course
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="min-h-11"
                disabled={creatingCourseBusy}
                onClick={() => {
                  setCreatingCourseRowId(null)
                  setNewCourseCode('')
                  setNewCourseTitle('')
                  setNewCourseDepartmentId('')
                  setNewCourseUnits('')
                                  }}
              >
                Cancel
              </Button>
            </div>
          }
        >
          <div className="space-y-5 px-5 py-5 sm:px-6">
            <div className="space-y-1.5">
              <Label htmlFor="new-course-code">Course code</Label>
              <Input
                id="new-course-code"
                value={newCourseCode}
                onChange={(e) => setNewCourseCode(e.target.value)}
                placeholder="CSC 301"
                disabled={creatingCourseBusy}
                maxLength={20}
                autoComplete="off"
              />
              <p className="text-xs text-muted-foreground">
                Saved in upper case, e.g. CSC 301.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="new-course-title">Title</Label>
              <Input
                id="new-course-title"
                value={newCourseTitle}
                onChange={(e) => setNewCourseTitle(e.target.value)}
                placeholder="Data Structures and Algorithms"
                disabled={creatingCourseBusy}
                maxLength={160}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="new-course-department">Department</Label>
              <select
                id="new-course-department"
                value={newCourseDepartmentId}
                onChange={(e) => setNewCourseDepartmentId(e.target.value)}
                disabled={creatingCourseBusy}
                className={tableFieldClass}
              >
                <option value="">Select department…</option>
                {taxonomy.departments.map((department) => (
                  <option key={department._id} value={department._id}>
                    {department.name}
                    {department.code ? ` (${department.code})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="new-course-level">Level</Label>
                <select
                  id="new-course-level"
                  value={newCourseLevel}
                  onChange={(e) => setNewCourseLevel(e.target.value)}
                  disabled={creatingCourseBusy}
                  className={tableFieldClass}
                >
                  {ACADEMIC_LEVELS.map((level) => (
                    <option key={level} value={level}>
                      {level} Level
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-course-units">Units (optional)</Label>
                <Input
                  id="new-course-units"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={12}
                  step={1}
                  value={newCourseUnits}
                  onChange={(e) => setNewCourseUnits(e.target.value)}
                  placeholder="3"
                  disabled={creatingCourseBusy}
                />
              </div>
            </div>

          </div>
        </RecordSheet>
      )}
    </div>
  )
}
