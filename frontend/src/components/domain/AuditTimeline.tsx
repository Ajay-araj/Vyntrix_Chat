import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { AuditEvent } from '../../api/client'
import { formatDateTime, formatLabel } from '../../lib/format'
import { EmptyState } from '../ui/States'

const routeMap: Record<string, string> = {
  quotation: '/quotations/',
  enquiry: '/enquiries/',
  product: '/inventory/',
  customer: '/customers/',
  follow_up: '/follow-ups?followUp=',
}

export function AuditTimeline({ events }: { events: AuditEvent[] }) {
  if (!events.length) {
    return (
      <EmptyState
        title="No activity recorded"
        description="Actions across enquiries, quotations, stock, and settings will appear here."
      />
    )
  }

  return (
    <ol className="divide-y divide-[#202020] px-5">
      {events.map((event) => {
        const base = routeMap[event.record_type]
        const isWarning = event.action.includes('BLOCKED') || event.action.includes('FAILED') || event.action.includes('REJECT')
        return (
          <li key={event.id} className="flex items-start gap-3.5 py-3.5">
            <span
              aria-hidden="true"
              className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                isWarning
                  ? 'border border-[#F2F2ED] bg-transparent'
                  : 'bg-[#F2F2ED]'
              }`}
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-[#F2F2ED]">{formatLabel(event.action)}</p>
              <p className="mt-0.5 break-words text-xs leading-relaxed text-[#898989]">{event.details}</p>
              <p className="mt-1 text-[11px] text-[#898989]">
                {event.actor_name} · {formatDateTime(event.created_at)}
              </p>
            </div>
            {base && (
              <Link
                to={`${base}${event.record_id}`}
                aria-label={`Open ${event.record_type}`}
                className="rounded-lg p-1.5 text-[#898989] transition-colors hover:bg-[#202020] hover:text-[#F2F2ED]"
              >
                <ArrowRight className="h-4 w-4" />
              </Link>
            )}
          </li>
        )
      })}
    </ol>
  )
}
