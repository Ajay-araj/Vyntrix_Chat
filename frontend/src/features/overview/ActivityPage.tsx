import { useState } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { ListChecks, RefreshCw } from 'lucide-react'
import { dashboardApi } from '../../api/dashboard.api'
import { AuditTimeline } from '../../components/domain/AuditTimeline'
import { Button } from '../../components/ui/Button'
import { Card, CardHeader } from '../../components/ui/Card'
import { Select } from '../../components/ui/Input'
import { PageHeader } from '../../components/ui/PageHeader'
import { EmptyState, ErrorNotice, LoadingState } from '../../components/ui/States'
import { formatLabel } from '../../lib/format'

const PAGE_SIZE = 50

export function ActivityPage() {
  const [action, setAction] = useState('')

  const actionsQuery = useQuery({
    queryKey: ['audit-actions'],
    queryFn: ({ signal }) => dashboardApi.auditActions(signal),
    refetchOnMount: 'always',
  })

  const auditQuery = useInfiniteQuery({
    queryKey: ['audit', action],
    queryFn: ({ signal, pageParam }) => dashboardApi.audit(action, PAGE_SIZE, signal, pageParam),
    initialPageParam: 0,
    getNextPageParam: (lastPage, _pages, offset) => lastPage.length === PAGE_SIZE ? offset + PAGE_SIZE : undefined,
    refetchOnMount: 'always',
  })
  const events = auditQuery.data?.pages.flat() ?? []

  async function refresh() {
    await Promise.all([auditQuery.refetch(), actionsQuery.refetch()])
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Activity Log"
        description="Review workspace events, who performed each action, and when it happened."
        actions={
          <Button variant="outline" size="sm" loading={auditQuery.isRefetching || actionsQuery.isRefetching}
            icon={<RefreshCw className="h-4 w-4" />} onClick={() => void refresh()}>
            Refresh
          </Button>
        }
      />

      <Card>
        <CardHeader
          title="Business Audit Events"
          icon={<ListChecks className="h-4 w-4" />}
          action={
            <Select
              aria-label="Filter by event type"
              value={action}
              onChange={(e) => setAction(e.target.value)}
              className="w-56"
            >
              <option value="">All events</option>
              {actionsQuery.data?.map((item) => (
                <option key={item} value={item}>
                  {formatLabel(item)}
                </option>
              ))}
            </Select>
          }
        />
        {(auditQuery.error || actionsQuery.error) && (
          <div className="p-5"><ErrorNotice error={auditQuery.error ?? actionsQuery.error} retry={() => void refresh()} /></div>
        )}
        {auditQuery.isPending && <LoadingState text="Loading audit events…" />}
        {auditQuery.data && (!events.length && action ? (
          <EmptyState title="No events of this type"
            action={<Button variant="ghost" size="sm" onClick={() => setAction('')}>Show all events</Button>} />
        ) : <AuditTimeline events={events} />)}
        {auditQuery.hasNextPage && (
          <div className="flex justify-center border-t border-white/8 p-4">
            <Button loading={auditQuery.isFetchingNextPage} onClick={() => void auditQuery.fetchNextPage()}>
              Load older events
            </Button>
          </div>
        )}
      </Card>
    </div>
  )
}
