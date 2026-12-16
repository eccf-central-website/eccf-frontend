/**
 * Academic Vault — /dashboard/resources (SDD §10.4).
 *
 * Visible to CSGB, Chaplains, and the Academic Team (lead and assistant) via
 * `requireSection('resources')` and the RBAC predicates in lib/dashboard/rbac.
 * Tabs are addressed by `?tab=overview|library|review|upload|taxonomy`; the
 * taxonomy tab is only rendered for sessions with `resources:taxonomy`.
 */

import type { Metadata } from 'next'
import PageContainer from '@/components/dashboard/shell/PageContainer'
import ResourcesClient, {
  type ResourcesTabId,
} from '@/components/dashboard/resources/ResourcesClient'
import type { VaultCapabilities } from '@/components/dashboard/resources/types'
import { requireSection } from '@/lib/dashboard/auth'
import {
  hasPermission,
  isAcademicTeamLead,
  isVaultOverseer,
  type AcademicSessionLike,
} from '@/lib/dashboard/rbac'
import {
  getDashboardBatches,
  getDashboardResources,
  getDashboardTaxonomy,
} from '@/lib/resources/dashboard'

export const metadata: Metadata = {
  title: 'Academic Vault — ECCF Exco Dashboard',
  description:
    'Upload, review and publish past questions and course materials for the public Academic Resources Vault.',
}

export const dynamic = 'force-dynamic'

const ALL_TABS: ResourcesTabId[] = ['overview', 'library', 'review', 'upload', 'taxonomy']

export default async function ResourcesDashboardPage({
  searchParams,
}: {
  searchParams?: { tab?: string | string[] }
}) {
  const session = await requireSection('resources')

  const [resources, taxonomy, batches] = await Promise.all([
    getDashboardResources(),
    getDashboardTaxonomy(),
    getDashboardBatches(),
  ])

  const permissionSession = session as unknown as Parameters<typeof hasPermission>[2]
  const vaultSession = session as unknown as AcademicSessionLike

  const capabilities: VaultCapabilities = {
    canUpload: hasPermission(session.role, 'resources:upload', permissionSession),
    canReview: hasPermission(session.role, 'resources:review', permissionSession),
    canPublish: hasPermission(session.role, 'resources:publish', permissionSession),
    canDelete: hasPermission(session.role, 'resources:delete', permissionSession),
    canTaxonomy: hasPermission(session.role, 'resources:taxonomy', permissionSession),
    canManageAll:
      isVaultOverseer(vaultSession) || isAcademicTeamLead(vaultSession),
  }

  const allowedTabs = ALL_TABS.filter(
    (tab) => tab !== 'taxonomy' || capabilities.canTaxonomy
  )
  const rawTab = Array.isArray(searchParams?.tab) ? searchParams?.tab[0] : searchParams?.tab
  const initialTab = allowedTabs.includes(rawTab as ResourcesTabId)
    ? (rawTab as ResourcesTabId)
    : 'overview'

  return (
    <PageContainer>
      <ResourcesClient
        initialTab={initialTab}
        resources={resources}
        taxonomy={taxonomy}
        batches={batches}
        capabilities={capabilities}
        session={{
          id: session.id || '',
          name: session.name || '',
        }}
      />
    </PageContainer>
  )
}
