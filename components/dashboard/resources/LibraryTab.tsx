'use client'

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  ArrowUpRight,
  CheckCircle2,
  ExternalLink,
  FileText,
  Loader2,
  Pencil,
  RotateCcw,
  Send,
  Trash2,
} from 'lucide-react'
import { DataToolbar } from '@/components/dashboard/ui/data-toolbar'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/dashboard/ui/table'
import { StatusBadge, type StatusBadgeVariant } from '@/components/dashboard/ui/status-badge'
import { RecordSheet } from '@/components/dashboard/ui/record-sheet'
import { ConfirmDialog } from '@/components/dashboard/ui/confirm-dialog'
import { Button } from '@/components/dashboard/ui/button'
import { Input } from '@/components/dashboard/ui/input'
import { Label } from '@/components/dashboard/ui/label'
import { toastFromResult } from '@/lib/dashboard/toast'
import { formatDate } from '@/lib/dashboard/format'
import {
  approveResource,
  archiveResource,
  restoreResource,
  submitForReview,
  updateResource,
} from '@/app/actions/resource-actions'
import { formatBytes } from '@/lib/resources/slug'
import {
  RESOURCE_SEMESTERS,
  RESOURCE_TYPES,
  type DashboardResourceRecord,
  type ResourceSemester,
  type ResourceStatus,
  type ResourceType,
} from '@/lib/resources/types'
import { ACADEMIC_LEVELS } from '@/lib/department-constants'
import type { VaultCapabilities, VaultSessionInfo } from './types'

const STATUS_VARIANT: Record<ResourceStatus, StatusBadgeVariant> = {
  draft: 'neutral',
  pending_review: 'warning',
  published: 'success',
  archived: 'destructive',
}

const STATUS_LABEL: Record<ResourceStatus, string> = {
  draft: 'Draft',
  pending_review: 'Pending review',
  published: 'Published',
  archived: 'Archived',
}

const fieldClass =
  'flex h-11 w-full rounded-[var(--radius-control)] border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50'

export interface LibraryTabProps {
  resources: DashboardResourceRecord[]
  capabilities: VaultCapabilities
  session: VaultSessionInfo
  onRefresh: () => void
}

export default function LibraryTab({
  resources,
  capabilities,
  session,
  onRefresh,
}: LibraryTabProps) {
  const [q, setQ] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [levelFilter, setLevelFilter] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase()
    return resources.filter((resource) => {
      if (statusFilter && resource.status !== statusFilter) return false
      if (levelFilter && resource.level !== levelFilter) return false
      if (!query) return true
      const haystack = [
        resource.code,
        resource.courseTitle,
        resource.title,
        resource.session,
        resource.departmentName,
        resource.facultyName,
        resource.uploadedByName || '',
      ]
        .join(' ')
        .toLowerCase()
      return query.split(/\s+/).every((token) => haystack.includes(token))
    })
  }, [resources, q, statusFilter, levelFilter])

  const selected = selectedId
    ? resources.find((resource) => resource._id === selectedId) || null
    : null

  const activeFilterCount = (statusFilter ? 1 : 0) + (levelFilter ? 1 : 0)

  function resetFilters() {
    setStatusFilter('')
    setLevelFilter('')
  }

  return (
    <div className="space-y-4">
      <DataToolbar
        searchValue={q}
        onSearchChange={setQ}
        searchLabel="Search resources"
        searchPlaceholder="Search by course code, title, session or uploader…"
        filters={
          <>
            <label htmlFor="vault-filter-status" className="sr-only">
              Filter by status
            </label>
            <select
              id="vault-filter-status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-10 rounded-[var(--radius-control)] border border-input bg-background px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">All statuses</option>
              <option value="draft">Draft</option>
              <option value="pending_review">Pending review</option>
              <option value="published">Published</option>
              <option value="archived">Archived</option>
            </select>
            <label htmlFor="vault-filter-level" className="sr-only">
              Filter by level
            </label>
            <select
              id="vault-filter-level"
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value)}
              className="h-10 rounded-[var(--radius-control)] border border-input bg-background px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">All levels</option>
              {ACADEMIC_LEVELS.map((level) => (
                <option key={level} value={level}>
                  {level} Level
                </option>
              ))}
            </select>
          </>
        }
        activeFilterCount={activeFilterCount}
        onResetFilters={resetFilters}
        meta={
          <p className="text-sm text-muted-foreground">
            Showing {filtered.length} of {resources.length}{' '}
            {resources.length === 1 ? 'resource' : 'resources'}
          </p>
        }
      />

      <div className="overflow-hidden rounded-2xl border border-border/60 bg-card shadow-sm">
        {filtered.length === 0 ? (
          <div className="px-4 py-12 text-center">
            <FileText
              className="mx-auto h-6 w-6 text-muted-foreground"
              aria-hidden="true"
            />
            <p className="mt-3 text-sm font-medium text-foreground">
              {resources.length === 0
                ? 'No resources have been uploaded yet.'
                : 'No resources match these filters.'}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {resources.length === 0
                ? 'Use the Upload tab to add the first set of papers.'
                : 'Try clearing the search or filters.'}
            </p>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="border-b border-border/60 hover:bg-transparent">
                <TableHead>Course</TableHead>
                <TableHead>Session</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Level</TableHead>
                <TableHead>Papers</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Uploaded by</TableHead>
                <TableHead>Updated</TableHead>
                <TableHead className="w-12">
                  <span className="sr-only">Edit</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((resource) => {
                const paperBytes = resource.papers.reduce(
                  (sum, paper) => sum + (paper.bytes || 0),
                  0
                )
                return (
                  <TableRow key={resource._id} className="border-b border-border/40 last:border-0">
                    <TableCell className="max-w-[260px]">
                      <button
                        type="button"
                        onClick={() => setSelectedId(resource._id)}
                        className="group text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 rounded-sm"
                      >
                        <span className="block text-sm font-semibold text-foreground group-hover:underline">
                          {resource.code} · {resource.courseTitle}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {resource.departmentName}
                        </span>
                      </button>
                    </TableCell>
                    <TableCell>
                      <span className="block text-sm text-foreground">
                        {resource.session}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {resource.semester} semester
                      </span>
                    </TableCell>
                    <TableCell className="text-sm">{resource.resourceType}</TableCell>
                    <TableCell className="whitespace-nowrap text-sm">
                      {resource.level}L
                    </TableCell>
                    <TableCell>
                      <span className="block text-sm text-foreground">
                        {resource.papers.length}{' '}
                        {resource.papers.length === 1 ? 'PDF' : 'PDFs'}
                      </span>
                      {paperBytes > 0 && (
                        <span className="block text-xs text-muted-foreground">
                          {formatBytes(paperBytes)}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <StatusBadge variant={STATUS_VARIANT[resource.status]} dot>
                        {STATUS_LABEL[resource.status]}
                      </StatusBadge>
                    </TableCell>
                    <TableCell className="max-w-[140px] truncate text-sm">
                      {resource.uploadedByName || '—'}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                      {resource._updatedAt ? formatDate(resource._updatedAt) : '—'}
                    </TableCell>
                    <TableCell>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Edit ${resource.code} ${resource.session}`}
                        onClick={() => setSelectedId(resource._id)}
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </div>

      {selected && (
        <LibraryEditorSheet
          key={selected._id}
          record={selected}
          capabilities={capabilities}
          session={session}
          onClose={() => setSelectedId(null)}
          onSaved={() => {
            onRefresh()
            setSelectedId(null)
          }}
        />
      )}
    </div>
  )
}

function LibraryEditorSheet({
  record,
  capabilities,
  session,
  onClose,
  onSaved,
}: {
  record: DashboardResourceRecord
  capabilities: VaultCapabilities
  session: VaultSessionInfo
  onClose: () => void
  onSaved: () => void
}) {
  const [title, setTitle] = useState(record.title)
  const [sessionValue, setSessionValue] = useState(record.session)
  const [semester, setSemester] = useState<ResourceSemester>(record.semester)
  const [resourceType, setResourceType] = useState<ResourceType>(record.resourceType)
  const [level, setLevel] = useState(record.level)
  const [description, setDescription] = useState(record.description || '')
  const [tags, setTags] = useState((record.tags || []).join(', '))
  const [paperLabels, setPaperLabels] = useState<Record<string, string>>(() =>
    Object.fromEntries(record.papers.map((paper) => [paper._key, paper.label]))
  )
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmArchive, setConfirmArchive] = useState(false)

  useEffect(() => {
    setTitle(record.title)
  }, [record._id, record.title])

  const isOwner =
    Boolean(record.uploadedById && record.uploadedById === session.id) ||
    session.id.startsWith('mock-')
  const canEdit =
    capabilities.canUpload &&
    record.status !== 'archived' &&
    (capabilities.canManageAll || isOwner)
  const canSubmit = canEdit && record.status === 'draft'
  const canApprove =
    capabilities.canPublish &&
    (record.status === 'draft' || record.status === 'pending_review')
  const canArchive = capabilities.canDelete && record.status !== 'archived'
  const canRestore = capabilities.canDelete && record.status === 'archived'
  const canOpenPublic = record.status === 'published' && record.courseSlug

  async function handleSave() {
    setBusy('save')
    const result = await updateResource(record._id, {
      title,
      session: sessionValue,
      semester,
      resourceType,
      level,
      description,
      tags: tags
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean),
      paperLabels: record.papers.map((paper) => ({
        _key: paper._key,
        label: paperLabels[paper._key] ?? paper.label,
      })),
    })
    setBusy(null)
    if (toastFromResult(result, { success: 'Resource saved.' })) onSaved()
  }

  async function handleAction(
    key: string,
    action: () => Promise<{ ok: true; data: { id: string } } | { ok: false; error: string }>,
    successMessage: string
  ) {
    setBusy(key)
    const result = await action()
    setBusy(null)
    if (toastFromResult(result, { success: successMessage })) onSaved()
  }

  return (
    <>
      <RecordSheet
        open
        onOpenChange={(open) => {
          if (!open && !busy) onClose()
        }}
        title={`${record.code} · ${record.session}`}
        description={`${record.courseTitle} — ${record.departmentName}`}
        headerExtra={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge variant={STATUS_VARIANT[record.status]} dot>
              {STATUS_LABEL[record.status]}
            </StatusBadge>
            <span className="text-xs text-muted-foreground">
              {record.papers.length} {record.papers.length === 1 ? 'PDF' : 'PDFs'}
            </span>
          </div>
        }
        footer={
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <Button
                type="button"
                className="min-h-11"
                onClick={handleSave}
                disabled={Boolean(busy)}
              >
                {busy === 'save' && (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                Save changes
              </Button>
            )}
            {canSubmit && (
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                disabled={Boolean(busy)}
                onClick={() =>
                  handleAction(
                    'submit',
                    () => submitForReview(record._id),
                    'Submitted for review.'
                  )
                }
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                Submit for review
              </Button>
            )}
            {canApprove && (
              <Button
                type="button"
                variant="default"
                className="min-h-11"
                disabled={Boolean(busy)}
                onClick={() =>
                  handleAction(
                    'approve',
                    () => approveResource(record._id),
                    'Published to the public vault.'
                  )
                }
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                Approve &amp; publish
              </Button>
            )}
            {canArchive && (
              <Button
                type="button"
                variant="outline"
                className="min-h-11 text-destructive hover:text-destructive"
                disabled={Boolean(busy)}
                onClick={() => setConfirmArchive(true)}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                Archive
              </Button>
            )}
            {canRestore && (
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                disabled={Boolean(busy)}
                onClick={() =>
                  handleAction(
                    'restore',
                    () => restoreResource(record._id),
                    'Resource restored as a draft.'
                  )
                }
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Restore as draft
              </Button>
            )}
          </div>
        }
      >
        <div className="space-y-5 px-5 py-5 sm:px-6">
          {record.reviewNotes && (
            <div className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-warning-foreground">
              <p className="font-semibold">Changes requested</p>
              <p className="mt-1">{record.reviewNotes}</p>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="editor-title">Title</Label>
            <Input
              id="editor-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={!canEdit}
              maxLength={200}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="editor-session">Session</Label>
              <Input
                id="editor-session"
                value={sessionValue}
                onChange={(e) => setSessionValue(e.target.value)}
                placeholder="2023/2024"
                disabled={!canEdit}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="editor-level">Level</Label>
              <select
                id="editor-level"
                value={level}
                onChange={(e) => setLevel(e.target.value)}
                disabled={!canEdit}
                className={fieldClass}
              >
                {ACADEMIC_LEVELS.map((option) => (
                  <option key={option} value={option}>
                    {option} Level
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="editor-semester">Semester</Label>
              <select
                id="editor-semester"
                value={semester}
                onChange={(e) => setSemester(e.target.value as ResourceSemester)}
                disabled={!canEdit}
                className={fieldClass}
              >
                {RESOURCE_SEMESTERS.map((option) => (
                  <option key={option} value={option}>
                    {option} Semester
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="editor-type">Resource type</Label>
              <select
                id="editor-type"
                value={resourceType}
                onChange={(e) => setResourceType(e.target.value as ResourceType)}
                disabled={!canEdit}
                className={fieldClass}
              >
                {RESOURCE_TYPES.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="editor-description">Description (optional)</Label>
            <textarea
              id="editor-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={!canEdit}
              rows={3}
              maxLength={600}
              className="flex min-h-[88px] w-full rounded-[var(--radius-control)] border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="editor-tags">Tags (comma separated)</Label>
            <Input
              id="editor-tags"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              disabled={!canEdit}
              placeholder="GST, carry-over, practical"
            />
          </div>

          <div>
            <h3 className="text-sm font-semibold text-foreground">Papers</h3>
            <ul className="mt-2 space-y-2">
              {record.papers.length === 0 && (
                <li className="rounded-xl border border-dashed border-border px-4 py-4 text-sm text-muted-foreground">
                  No PDFs attached to this resource.
                </li>
              )}
              {record.papers.map((paper, index) => (
                <li
                  key={paper._key || index}
                  className="rounded-xl border border-border/60 bg-muted/20 p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Label
                      htmlFor={`paper-label-${paper._key || index}`}
                      className="text-xs font-medium text-muted-foreground"
                    >
                      Paper {index + 1} label
                    </Label>
                    {paper.url && (
                      <Link
                        href={paper.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-accent-foreground hover:underline"
                      >
                        Open PDF
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    )}
                  </div>
                  <Input
                    id={`paper-label-${paper._key || index}`}
                    value={paperLabels[paper._key] ?? paper.label}
                    onChange={(e) =>
                      setPaperLabels((prev) => ({
                        ...prev,
                        [paper._key]: e.target.value,
                      }))
                    }
                    disabled={!canEdit}
                    className="mt-2"
                    maxLength={120}
                  />
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    {formatBytes(paper.bytes)}
                    {paper.pageCount ? ` · ${paper.pageCount} pages` : ''}
                    {paper.storageProvider === 'r2' ? ' · Cloudflare R2' : ''}
                  </p>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-xl border border-border/60 bg-muted/30 p-3 text-xs text-muted-foreground">
            <p>
              Uploaded by {record.uploadedByName || 'Academic Team'}
              {record._createdAt ? ` on ${formatDate(record._createdAt)}` : ''}
            </p>
            {record.reviewedByName && (
              <p className="mt-1">
                Reviewed by {record.reviewedByName}
                {record.reviewedAt ? ` on ${formatDate(record.reviewedAt)}` : ''}
              </p>
            )}
          </div>

          {canOpenPublic && (
            <Button asChild variant="outline" className="min-h-11 w-full">
              <Link
                href={`/resources/${record.facultySlug}/${record.departmentSlug}/${record.courseSlug}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                View on public vault
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
          )}
        </div>
      </RecordSheet>

      <ConfirmDialog
        open={confirmArchive}
        onOpenChange={setConfirmArchive}
        title={`Archive ${record.code} ${record.session}?`}
        description="The resource disappears from the public vault immediately. The PDF assets stay recoverable and the resource can be restored as a draft later."
        confirmLabel="Archive resource"
        loading={busy === 'archive'}
        loadingLabel="Archiving…"
        tone="destructive"
        onConfirm={async () => {
          setConfirmArchive(false)
          await handleAction(
            'archive',
            () => archiveResource(record._id),
            'Resource archived.'
          )
        }}
      />
    </>
  )
}
