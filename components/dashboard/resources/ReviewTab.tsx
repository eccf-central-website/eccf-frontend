'use client'

import { useMemo, useState } from 'react'
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Loader2,
  MessageSquareWarning,
} from 'lucide-react'
import { Button } from '@/components/dashboard/ui/button'
import { StatusBadge } from '@/components/dashboard/ui/status-badge'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/dashboard/ui/card'
import { toastError, toastFromResult } from '@/lib/dashboard/toast'
import { formatDate, formatShortDate } from '@/lib/dashboard/format'
import { approveResource, requestChanges } from '@/app/actions/resource-actions'
import { formatBytes } from '@/lib/resources/slug'
import type { DashboardResourceRecord } from '@/lib/resources/types'
import { cn } from '@/lib/utils'
import type { VaultCapabilities } from './types'

export interface ReviewTabProps {
  resources: DashboardResourceRecord[]
  capabilities: VaultCapabilities
  onRefresh: () => void
}

export default function ReviewTab({
  resources,
  capabilities,
  onRefresh,
}: ReviewTabProps) {
  const queue = useMemo(
    () =>
      resources
        .filter((resource) => resource.status === 'pending_review')
        .sort((a, b) => (a._createdAt || '').localeCompare(b._createdAt || '')),
    [resources]
  )

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = queue.find((item) => item._id === selectedId) || queue[0] || null

  const [paperIndex, setPaperIndex] = useState(0)
  const [showRequestForm, setShowRequestForm] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<string | null>(null)

  if (queue.length === 0) {
    return (
      <Card className="border-0">
        <CardContent className="flex flex-col items-center px-6 py-14 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-success/10 text-success">
            <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
          </span>
          <p className="mt-4 text-base font-semibold text-foreground">
            Nothing waiting for review
          </p>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            Submitted uploads appear here, oldest first. Approving a resource publishes it to
            the public Academic Vault.
          </p>
        </CardContent>
      </Card>
    )
  }

  const activePaper = selected?.papers[Math.min(paperIndex, Math.max(selected.papers.length - 1, 0))]

  async function handleApprove() {
    if (!selected) return
    setBusy('approve')
    const result = await approveResource(selected._id)
    setBusy(null)
    if (toastFromResult(result, { success: 'Approved and published to the public vault.' })) {
      setSelectedId(null)
      setShowRequestForm(false)
      setPaperIndex(0)
      onRefresh()
    }
  }

  async function handleRequestChanges() {
    if (!selected) return
    if (note.trim().length < 3) {
      toastError('Add a short note so the uploader knows what to change.')
      return
    }
    setBusy('changes')
    const result = await requestChanges(selected._id, note)
    setBusy(null)
    if (toastFromResult(result, { success: 'Returned to the uploader for changes.' })) {
      setNote('')
      setShowRequestForm(false)
      setSelectedId(null)
      setPaperIndex(0)
      onRefresh()
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-foreground">Review queue</h2>
          <StatusBadge variant="warning" dot>
            {queue.length} pending
          </StatusBadge>
        </div>
        <ul className="space-y-2">
          {queue.map((item) => {
            const active = selected?._id === item._id
            return (
              <li key={item._id}>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId(item._id)
                    setPaperIndex(0)
                    setShowRequestForm(false)
                    setNote('')
                  }}
                  aria-current={active ? 'true' : undefined}
                  className={cn(
                    'w-full rounded-xl border px-3.5 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                    active
                      ? 'border-primary bg-primary/5'
                      : 'border-border/60 bg-card hover:bg-muted/40'
                  )}
                >
                  <span className="block text-sm font-semibold text-foreground">
                    {item.code} · {item.session}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                    {item.semester} semester · {item.resourceType} · {item.papers.length}{' '}
                    {item.papers.length === 1 ? 'PDF' : 'PDFs'}
                  </span>
                  <span className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                    {item.uploadedByName || 'Academic Team'}
                    {item._createdAt ? ` · ${formatShortDate(item._createdAt)}` : ''}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>

      {selected && (
        <Card className="min-w-0 border-0">
          <CardHeader className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {selected.code} · {selected.level} Level
                </p>
                <CardTitle className="mt-1 font-sans text-xl font-semibold leading-snug text-foreground">
                  {selected.title}
                </CardTitle>
                <CardDescription className="mt-1">
                  {selected.courseTitle} — {selected.departmentName} · {selected.facultyName}
                </CardDescription>
              </div>
              <StatusBadge variant="warning" dot>
                Pending review
              </StatusBadge>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl border border-border/60 bg-muted/20 p-3 text-sm sm:grid-cols-4">
              <div>
                <dt className="text-xs text-muted-foreground">Session</dt>
                <dd className="font-medium text-foreground">{selected.session}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Semester</dt>
                <dd className="font-medium text-foreground">{selected.semester}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Type</dt>
                <dd className="font-medium text-foreground">{selected.resourceType}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Uploaded by</dt>
                <dd className="font-medium text-foreground">
                  {selected.uploadedByName || 'Academic Team'}
                </dd>
              </div>
            </dl>
            {selected.description && (
              <p className="text-sm leading-relaxed text-muted-foreground">
                {selected.description}
              </p>
            )}
            {selected.tags && selected.tags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {selected.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </CardHeader>

          <CardContent className="space-y-4">
            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <FileText className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  Papers ({selected.papers.length})
                </h3>
                {selected.papers.length > 1 && (
                  <div className="flex flex-wrap gap-1.5">
                    {selected.papers.map((paper, index) => (
                      <button
                        key={paper._key || index}
                        type="button"
                        onClick={() => setPaperIndex(index)}
                        aria-pressed={paperIndex === index}
                        className={cn(
                          'min-h-9 rounded-lg border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          paperIndex === index
                            ? 'border-primary bg-primary/10 text-accent-foreground'
                            : 'border-border bg-card text-muted-foreground hover:text-foreground'
                        )}
                      >
                        {paper.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {activePaper?.url ? (
                <div className="overflow-hidden rounded-xl border border-border/60 bg-muted/20">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-foreground">
                        {activePaper.label}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {formatBytes(activePaper.bytes)}
                        {activePaper.pageCount ? ` · ${activePaper.pageCount} pages` : ''}
                      </p>
                    </div>
                    <Button asChild variant="outline" size="sm" className="min-h-9">
                      <a
                        href={activePaper.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Open in new tab
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    </Button>
                  </div>
                  <iframe
                    key={`${selected._id}-${activePaper._key || paperIndex}`}
                    src={activePaper.url}
                    title={`PDF preview: ${activePaper.label}`}
                    className="h-[460px] w-full bg-muted/30"
                  />
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
                  No preview URL is available for this paper.
                </div>
              )}
            </div>

            {!capabilities.canPublish && (
              <div
                role="note"
                className="rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground"
              >
                Only an Academic Team member or an overseer can approve and publish.
              </div>
            )}

            {showRequestForm && (
              <div className="space-y-2 rounded-xl border border-warning/40 bg-warning/10 p-3">
                <label
                  htmlFor="review-change-note"
                  className="text-sm font-semibold text-warning-foreground"
                >
                  What needs to change?
                </label>
                <textarea
                  id="review-change-note"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={3}
                  maxLength={400}
                  placeholder="e.g. Wrong session — this paper is 2022/2023, not 2023/2024."
                  className="flex min-h-[88px] w-full rounded-[var(--radius-control)] border border-input bg-background px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    disabled={Boolean(busy)}
                    onClick={handleRequestChanges}
                  >
                    {busy === 'changes' && (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    )}
                    Send back to uploader
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="min-h-11"
                    disabled={Boolean(busy)}
                    onClick={() => {
                      setShowRequestForm(false)
                      setNote('')
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-4">
              <Button
                type="button"
                className="min-h-11"
                disabled={Boolean(busy) || !capabilities.canPublish}
                onClick={handleApprove}
              >
                {busy === 'approve' ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                )}
                Approve &amp; publish
              </Button>
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                disabled={Boolean(busy)}
                onClick={() => setShowRequestForm((value) => !value)}
              >
                <MessageSquareWarning className="h-4 w-4" aria-hidden="true" />
                Request changes
              </Button>
              <span className="text-xs text-muted-foreground">
                Submitted {selected._createdAt ? formatDate(selected._createdAt) : 'recently'}
              </span>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
