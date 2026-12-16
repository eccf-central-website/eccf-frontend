import PageContainer from '@/components/dashboard/shell/PageContainer'
import LoadingRegion from '@/components/dashboard/states/LoadingRegion'
import PageHeaderSkeleton from '@/components/dashboard/states/PageHeaderSkeleton'
import { StatGridSkeleton } from '@/components/dashboard/states/StatCardSkeleton'
import TableSkeleton from '@/components/dashboard/states/TableSkeleton'
import { Skeleton } from '@/components/dashboard/ui/skeleton'

export default function ResourcesLoading() {
  return (
    <PageContainer>
      <LoadingRegion label="Loading academic vault…" announce={true}>
        <div className="space-y-5">
          <PageHeaderSkeleton announce={false} action={true} />
          <div className="flex gap-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-10 w-24 rounded-full" />
            ))}
          </div>
          <StatGridSkeleton count={4} announce={false} />
          <TableSkeleton
            rows={6}
            columns={6}
            pagination={false}
            announce={false}
            label="Loading vault resources…"
          />
        </div>
      </LoadingRegion>
    </PageContainer>
  )
}
