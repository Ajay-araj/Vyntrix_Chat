import type { ReactNode } from 'react'
import { AlertCircle, CircleDot, LoaderCircle, RefreshCw } from 'lucide-react'
import { ApiError } from '../../api/client'
import { Button } from './Button'

export function Skeleton({ className = 'h-4 w-full' }: { className?: string }) {
  return (
    <div
      className={`animate-pulse rounded-xl border border-[#202020]/60 bg-[#111111] ${className}`}
      aria-hidden="true"
    />
  )
}

export function LoadingState({ text = 'Loading workspace…' }: { text?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-3 px-6 py-12 text-sm text-[#898989]">
      <LoaderCircle className="h-5 w-5 animate-spin text-[#F2F2ED]" aria-hidden="true" />
      <span className="font-mono-num text-xs uppercase tracking-wider text-[#F2F2ED]">{text}</span>
    </div>
  )
}

export function EmptyState({
  title = 'Nothing here yet',
  description,
  action,
  icon,
}: {
  title?: string
  description?: ReactNode
  action?: ReactNode
  icon?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2.5 px-6 py-12 text-center">
      <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#202020] bg-[#111111] text-[#F2F2ED]">
        {icon ?? <CircleDot className="h-5 w-5" aria-hidden="true" />}
      </div>
      <p className="font-display text-base font-semibold text-[#F2F2ED]">{title}</p>
      {description && <p className="max-w-md text-xs leading-relaxed text-[#898989]">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

export function ErrorNotice({ error, retry }: { error: unknown; retry?: () => void }) {
  if (!error) return null
  const details = error instanceof ApiError ? error.details : null
  const shortages =
    details && typeof details === 'object' && 'items' in details && Array.isArray(details.items)
      ? (details.items as Array<{
          sku: string
          name: string
          available: number
          required: number
          active: boolean
        }>)
      : []

  const message =
    error instanceof Error ? error.message : typeof error === 'string' ? error : 'The request could not be completed.'

  return (
    <div
      role="alert"
      className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-[#898989]/60 bg-[#111111] px-4 py-3 text-sm text-[#F2F2ED]"
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#F2F2ED]" aria-hidden="true" />
        <div className="min-w-0 space-y-1">
          <p className="font-medium text-[#F2F2ED]">{message}</p>
          {shortages.length > 0 && (
            <ul className="list-disc space-y-0.5 pl-4 text-xs text-[#898989]">
              {shortages.map((item) => (
                <li key={item.sku}>
                  {item.name} ({item.sku}) — {item.required} requested, {item.available} available
                  {item.active ? '' : ' · inactive'}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {retry && (
        <Button variant="outline" size="sm" onClick={retry} icon={<RefreshCw className="h-3.5 w-3.5" />}>
          Retry
        </Button>
      )}
    </div>
  )
}
