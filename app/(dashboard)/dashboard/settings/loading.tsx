/**
 * Personal Settings loading skeleton — /dashboard/settings/loading.tsx
 * Mirrors the settings page geometry: PageHeader, profile card, and an
 * appearance card.
 */

import PageContainer from '@/components/dashboard/shell/PageContainer'
import LoadingRegion from '@/components/dashboard/states/LoadingRegion'
import PageHeaderSkeleton from '@/components/dashboard/states/PageHeaderSkeleton'
import { Skeleton } from '@/components/dashboard/ui/skeleton'

export default function SettingsLoading() {
  return (
    <PageContainer>
      <LoadingRegion label="Loading settings…" announce={true}>
        <div className="space-y-6">
          <PageHeaderSkeleton announce={false} action={false} />

          <div aria-hidden="true" className="space-y-6">
            {/* Profile card */}
            <div className="rounded-[var(--radius-card)] bg-card p-5 shadow-sm sm:p-6">
              <Skeleton className="h-5 w-24 rounded-md" />
              <Skeleton className="mt-2 h-4 w-full max-w-md rounded-md" />

              <div className="mt-5 flex flex-col gap-5 sm:flex-row sm:items-start">
                <div className="flex flex-col items-center gap-3 sm:items-start">
                  <Skeleton className="h-24 w-24 rounded-full" />
                  <Skeleton className="h-11 w-32 rounded-[var(--radius-control)]" />
                </div>
                <div className="grid flex-1 gap-x-8 gap-y-4 sm:grid-cols-2">
                  {Array.from({ length: 6 }).map((_, index) => (
                    <div key={index} className="space-y-1.5">
                      <Skeleton className="h-3.5 w-24 rounded-md" />
                      <Skeleton className="h-4 w-36 max-w-full rounded-md" />
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Appearance card */}
            <div className="rounded-[var(--radius-card)] bg-card p-5 shadow-sm sm:p-6">
              <Skeleton className="h-5 w-28 rounded-md" />
              <Skeleton className="mt-2 h-4 w-full max-w-lg rounded-md" />
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <Skeleton className="h-[76px] rounded-[var(--radius-control)]" />
                <Skeleton className="h-[76px] rounded-[var(--radius-control)]" />
              </div>
            </div>
          </div>
        </div>
      </LoadingRegion>
    </PageContainer>
  )
}
