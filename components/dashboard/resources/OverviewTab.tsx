'use client'

import Link from 'next/link'
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Clock,
  Database,
  FileText,
} from 'lucide-react'
import { KpiStrip, type KpiStripItem } from '@/components/dashboard/ui/kpi-strip'
import { StatusBadge, type StatusBadgeVariant } from '@/components/dashboard/ui/status-badge'
import { Button } from '@/components/dashboard/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/dashboard/ui/card'
import { formatCount, formatShortDate } from '@/lib/dashboard/format'
import { formatBytes, sessionRange } from '@/lib/resources/slug'
import type {
  DashboardBatchRecord,
  DashboardTaxonomyOptions,
} from '@/lib/resources/dashboard'
import type { DashboardResourceRecord, ResourceStatus } from '@/lib/resources/types'
import type { VaultCapabilities } from './types'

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

function expectedSessions(now = new Date()): string[] {
  const year = now.getFullYear()
  const month = now.getMonth()
  const currentStart = month >= 7 ? year : year - 1
  return Array.from({ length: 4 }, (_, index) => {
    const start = currentStart - index
    return `${start}/${start + 1}`
  })
}

export interface OverviewTabProps {
  resources: DashboardResourceRecord[]
  taxonomy: DashboardTaxonomyOptions
  batches: DashboardBatchRecord[]
  capabilities: VaultCapabilities
}

export default function OverviewTab({
  resources,
  taxonomy,
  batches,
  capabilities,
}: OverviewTabProps) {
  const published = resources.filter((r) => r.status === 'published')
  const pending = resources.filter((r) => r.status === 'pending_review')
  const publishedPapers = published.reduce((sum, r) => sum + r.papers.length, 0)
  const coveredSessions = Array.from(new Set(published.map((r) => r.session)))
  const expected = expectedSessions()
  const expectedCovered = expected.filter((s) => coveredSessions.includes(s)).length

  const storageBytes = resources
    .filter((r) => r.status !== 'archived')
    .reduce(
      (sum, r) => sum + r.papers.reduce((paperSum, p) => paperSum + (p.bytes || 0), 0),
      0
    )

  const kpis: KpiStripItem[] = [
    {
      id: 'published-papers',
      label: 'Published papers',
      value: formatCount(publishedPapers),
      caption: `${formatCount(published.length)} published ${
        published.length === 1 ? 'resource' : 'resources'
      }`,
      icon: <FileText className="h-4 w-4" aria-hidden="true" />,
      tone: 'success',
    },
    {
      id: 'pending-review',
      label: 'Pending review',
      value: formatCount(pending.length),
      caption: pending.length > 0 ? 'Waiting for a Lead to approve' : 'Queue is clear',
      icon: <Clock className="h-4 w-4" aria-hidden="true" />,
      tone: pending.length > 0 ? 'warning' : 'neutral',
    },
    {
      id: 'sessions',
      label: 'Sessions covered',
      value: `${expectedCovered} / ${expected.length}`,
      caption: sessionRange(coveredSessions) || 'No sessions yet',
      icon: <CalendarDays className="h-4 w-4" aria-hidden="true" />,
      tone: expectedCovered >= expected.length ? 'success' : 'primary',
    },
    {
      id: 'storage',
      label: 'Storage used',
      value: formatBytes(storageBytes),
      caption: `${formatCount(
        resources.reduce((sum, r) => sum + r.papers.length, 0)
      )} PDFs across all statuses`,
      icon: <Database className="h-4 w-4" aria-hidden="true" />,
      tone: 'neutral',
    },
  ]

  // Coverage gaps: departments with fewer than 3 distinct sessions published.
  const sessionsByDept = new Map<string, Set<string>>()
  const publishedByDept = new Map<string, number>()
  for (const resource of published) {
    const set = sessionsByDept.get(resource.departmentSlug) || new Set<string>()
    set.add(resource.session)
    sessionsByDept.set(resource.departmentSlug, set)
    publishedByDept.set(
      resource.departmentSlug,
      (publishedByDept.get(resource.departmentSlug) || 0) + 1
    )
  }

  const departments =
    taxonomy.departments.length > 0
      ? taxonomy.departments
      : Array.from(new Set(published.map((r) => r.departmentSlug))).map((slug) => {
          const sample = published.find((r) => r.departmentSlug === slug)
          return {
            _id: slug,
            name: sample?.departmentName || slug,
            slug,
            facultySlug: sample?.facultySlug || '',
          }
        })

  const gaps = departments
    .map((dept) => {
      const sessions = sessionsByDept.get(dept.slug) || new Set<string>()
      return {
        slug: dept.slug,
        name: dept.name,
        sessions: sessions.size,
        resources: publishedByDept.get(dept.slug) || 0,
      }
    })
    .filter((dept) => dept.sessions < 3)
    .sort((a, b) => a.sessions - b.sessions || a.name.localeCompare(b.name))

  const recent = [...resources]
    .sort((a, b) => {
      const aDate = a._updatedAt || a._createdAt || ''
      const bDate = b._updatedAt || b._createdAt || ''
      return bDate.localeCompare(aDate)
    })
    .slice(0, 6)

  return (
    <div className="space-y-5 sm:space-y-6">
      <KpiStrip items={kpis} ariaLabel="Academic vault summary" />

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="border-0">
          <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
            <div className="space-y-1">
              <CardTitle className="font-sans text-base font-semibold text-foreground">
                Coverage gaps
              </CardTitle>
              <CardDescription>
                Departments with fewer than 3 published sessions.
              </CardDescription>
            </div>
            <StatusBadge variant={gaps.length > 0 ? 'warning' : 'success'}>
              {gaps.length > 0 ? `${gaps.length} to fill` : 'All covered'}
            </StatusBadge>
          </CardHeader>
          <CardContent>
            {gaps.length === 0 ? (
              <div className="flex items-start gap-2.5 rounded-xl bg-success/10 px-4 py-3 text-sm text-success">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Every department has at least three sessions of published material.
                </span>
              </div>
            ) : (
              <ul className="divide-y divide-border/60">
                {gaps.slice(0, 8).map((dept) => (
                  <li
                    key={dept.slug}
                    className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">
                        {dept.name}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {dept.resources} published{' '}
                        {dept.resources === 1 ? 'resource' : 'resources'}
                      </p>
                    </div>
                    <StatusBadge
                      variant={dept.sessions === 0 ? 'destructive' : 'warning'}
                      dot
                    >
                      {dept.sessions} {dept.sessions === 1 ? 'session' : 'sessions'}
                    </StatusBadge>
                  </li>
                ))}
              </ul>
            )}
            {gaps.length > 8 && (
              <p className="mt-3 text-xs text-muted-foreground">
                +{gaps.length - 8} more departments with gaps.
              </p>
            )}
            {capabilities.canUpload && gaps.length > 0 && (
              <div className="mt-4">
                <Button asChild variant="outline" size="sm" className="min-h-11">
                  <Link href="?tab=upload">Upload papers for a gap</Link>
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border-0">
          <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
            <div className="space-y-1">
              <CardTitle className="font-sans text-base font-semibold text-foreground">
                Recent uploads
              </CardTitle>
              <CardDescription>Latest resources touched in the vault.</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm" className="min-h-11">
              <Link href="?tab=library">Open library</Link>
            </Button>
          </CardHeader>
          <CardContent>
            {recent.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border px-4 py-6 text-center">
                <AlertTriangle
                  className="mx-auto h-5 w-5 text-muted-foreground"
                  aria-hidden="true"
                />
                <p className="mt-2 text-sm font-medium text-foreground">
                  No resources yet
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Upload the first set of past questions to populate the vault.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-border/60">
                {recent.map((resource) => (
                  <li
                    key={resource._id}
                    className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">
                        {resource.code} · {resource.session} · {resource.semester} ·{' '}
                        {resource.resourceType}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {resource.uploadedByName || 'Academic Team'}
                        {resource._updatedAt
                          ? ` · ${formatShortDate(resource._updatedAt)}`
                          : ''}
                      </p>
                    </div>
                    <StatusBadge
                      variant={STATUS_VARIANT[resource.status]}
                      dot
                      className="shrink-0"
                    >
                      {STATUS_LABEL[resource.status]}
                    </StatusBadge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      {batches.length > 0 && (
        <Card className="border-0">
          <CardHeader className="space-y-1">
            <CardTitle className="font-sans text-base font-semibold text-foreground">
              Recent upload batches
            </CardTitle>
            <CardDescription>
              Audit log of bulk upload runs from the Upload tab.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-border/60">
              {batches.map((batch) => (
                <li
                  key={batch._id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">
                      {batch.label}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {batch.uploadedByName || 'Academic Team'}
                      {batch.createdAt || batch._createdAt
                        ? ` · ${formatShortDate(batch.createdAt || batch._createdAt || '')}`
                        : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge variant="success" dot>
                      {batch.successCount}/{batch.fileCount} saved
                    </StatusBadge>
                    {batch.failureCount > 0 && (
                      <StatusBadge variant="destructive" dot>
                        {batch.failureCount} failed
                      </StatusBadge>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
