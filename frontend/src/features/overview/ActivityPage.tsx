import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ListChecks } from 'lucide-react'
import { dashboardApi } from '../../api/dashboard.api'
import { AuditTimeline } from '../../components/domain/AuditTimeline'
import { Card, CardHeader } from '../../components/ui/Card'
import { Select } from '../../components/ui/Input'
import { PageHeader } from '../../components/ui/PageHeader'
import { ErrorNotice, LoadingState } from '../../components/ui/States'
import { formatLabel } from '../../lib/format'

export function ActivityPage() {
  const [action, setAction] = useState('')

  const actionsQuery = useQuery({
    queryKey: ['audit-actions'],
    queryFn: ({ signal }) => dashboardApi.auditActions(signal),
  })

  const auditQuery = useQuery({
    queryKey: ['audit', action],
    queryFn: ({ signal }) => dashboardApi.audit(action, 200, signal),
  })

  return (
    <div className="space-y-6">
      <PageHeader
        title="Activity Log"
        description="Inspect every recorded action, actor, and timestamp across your tenant."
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
        <div className="p-5">
          <ErrorNotice
            error={auditQuery.error ?? actionsQuery.error}
            retry={() => {
              if (actionsQuery.error) void actionsQuery.refetch()
              else void auditQuery.refetch()
            }}
          />
          {auditQuery.isLoading && !auditQuery.data && <LoadingState text="Loading audit events…" />}
        </div>
        {auditQuery.data && <AuditTimeline events={auditQuery.data} />}
      </Card>
    </div>
  )
}
