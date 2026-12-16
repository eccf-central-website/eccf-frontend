'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import {
  ClipboardCheck,
  FolderTree,
  LayoutDashboard,
  LibraryBig,
  RefreshCw,
  UploadCloud,
} from 'lucide-react'
import { PageHeader } from '@/components/dashboard/ui/page-header'
import { Button } from '@/components/dashboard/ui/button'
import { StatusBadge } from '@/components/dashboard/ui/status-badge'
import { toastFromResult } from '@/lib/dashboard/toast'
import { refreshVaultCache } from '@/app/actions/resource-actions'
import type {
  DashboardBatchRecord,
  DashboardTaxonomyOptions,
} from '@/lib/resources/dashboard'
import type { DashboardResourceRecord } from '@/lib/resources/types'
import { cn } from '@/lib/utils'
import OverviewTab from './OverviewTab'
import LibraryTab from './LibraryTab'
import ReviewTab from './ReviewTab'
import UploadTab from './UploadTab'
import TaxonomyTab from './TaxonomyTab'
import type { VaultCapabilities, VaultSessionInfo } from './types'

export type ResourcesTabId = 'overview' | 'library' | 'review' | 'upload' | 'taxonomy'

export interface ResourcesClientProps {
  initialTab: ResourcesTabId
  resources: DashboardResourceRecord[]
  taxonomy: DashboardTaxonomyOptions
  batches: DashboardBatchRecord[]
  capabilities: VaultCapabilities
  session: VaultSessionInfo
}

interface TabDef {
  id: ResourcesTabId
  label: string
  icon: typeof LayoutDashboard
  count?: number
}

export default function ResourcesClient({
  initialTab,
  resources,
  taxonomy,
  batches,
  capabilities,
  session,
}: ResourcesClientProps) {
  const router = useRouter()
  const pathname = usePathname()
  const [activeTab, setActiveTab] = useState<ResourcesTabId>(initialTab)
  const [isRefreshing, startRefresh] = useTransition()

  const pendingCount = resources.filter((r) => r.status === 'pending_review').length
  const tabs: TabDef[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'library', label: 'Library', icon: LibraryBig, count: resources.length },
    { id: 'review', label: 'Review', icon: ClipboardCheck, count: pendingCount },
    { id: 'upload', label: 'Upload', icon: UploadCloud },
    ...(capabilities.canTaxonomy
      ? [{ id: 'taxonomy' as const, label: 'Taxonomy', icon: FolderTree }]
      : []),
  ]

  function handleRefresh() {
    startRefresh(async () => {
      const result = await refreshVaultCache()
      toastFromResult(result, { success: 'Public vault cache refreshed.' })
    })
  }

  return (
    <div className="space-y-5 sm:space-y-6">
      <PageHeader
        eyebrow="Academics"
        title="Academic Vault"
        description="Upload, review and publish past questions and course materials for the public Academic Resources Vault. Everything stays private until an Academic Lead approves it."
        primaryAction={
          capabilities.canUpload ? (
            <Button asChild className="min-h-11">
              <Link
                href={`${pathname}?tab=upload`}
                onClick={() => setActiveTab('upload')}
              >
                <UploadCloud className="h-4 w-4" aria-hidden="true" />
                Upload papers
              </Link>
            </Button>
          ) : undefined
        }
        secondaryActions={
          <>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={handleRefresh}
              disabled={isRefreshing}
            >
              <RefreshCw
                className={cn('h-4 w-4', isRefreshing && 'animate-spin')}
                aria-hidden="true"
              />
              Refresh cache
            </Button>
            <Button asChild variant="outline" className="min-h-11">
              <Link href="/resources" target="_blank" rel="noopener noreferrer">
                View public vault
              </Link>
            </Button>
          </>
        }
      />

      <nav
        aria-label="Academic vault sections"
        className="flex gap-2 overflow-x-auto pb-1"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon
          const active = activeTab === tab.id
          return (
            <Link
              key={tab.id}
              href={`${pathname}?tab=${tab.id}`}
              scroll={false}
              onClick={() => setActiveTab(tab.id)}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                active
                  ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                  : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
              )}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              {tab.label}
              {typeof tab.count === 'number' && tab.count > 0 && (
                <StatusBadge
                  variant={active ? 'neutral' : tab.id === 'review' ? 'warning' : 'neutral'}
                  dot
                  className={cn(
                    'px-2 py-0.5 text-[11px]',
                    active && 'bg-primary-foreground/20 text-primary-foreground'
                  )}
                >
                  {tab.count}
                </StatusBadge>
              )}
            </Link>
          )
        })}
      </nav>

      {capabilities.canUpload && !capabilities.canPublish && (
        <div
          role="note"
          className="rounded-xl border border-border bg-muted/50 px-4 py-3 text-sm text-muted-foreground"
        >
          You can upload, edit and submit drafts. Publishing, archiving and taxonomy changes
          are reserved for the Academic Team Lead.
        </div>
      )}

      {activeTab === 'overview' && (
        <OverviewTab
          resources={resources}
          taxonomy={taxonomy}
          batches={batches}
          capabilities={capabilities}
        />
      )}

      {activeTab === 'library' && (
        <LibraryTab
          resources={resources}
          capabilities={capabilities}
          session={session}
          onRefresh={() => router.refresh()}
        />
      )}

      {activeTab === 'review' && (
        <ReviewTab
          resources={resources}
          capabilities={capabilities}
          onRefresh={() => router.refresh()}
        />
      )}

      {activeTab === 'upload' && (
        <UploadTab
          taxonomy={taxonomy}
          capabilities={capabilities}
          existingResources={resources}
          onRefresh={() => router.refresh()}
        />
      )}

      {activeTab === 'taxonomy' && capabilities.canTaxonomy && (
        <TaxonomyTab
          taxonomy={taxonomy}
          resources={resources}
          onRefresh={() => router.refresh()}
        />
      )}
    </div>
  )
}
