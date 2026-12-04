import type { ReactNode } from 'react'
import { AlertCircle, ArrowRight, CircleDot, LoaderCircle } from 'lucide-react'
import { Link } from 'react-router-dom'
import { ApiError, label, timeLabel } from './api'
import type { AuditEvent } from './api'

export function Brand() {
  return <Link to="/" className="brand" aria-label="VYNTRIX CHAT home">
    <span className="brand-icon" aria-hidden="true">
      <svg viewBox="0 0 28 28" fill="none"><path d="M5 7h6l4 9 4-9h5l-8 16h-3L5 7Z" fill="currentColor"/><path d="M5 7h6l4 9-2 7L5 7Z" fill="#8CC5A6"/></svg>
    </span>
    <span>VYNTRIX <small>CHAT</small></span>
  </Link>
}

export function Page({ title, description, actions, children }: {
  title: string; description: string; actions?: ReactNode; children: ReactNode
}) {
  return <section className="page">
    <header className="page-head">
      <div><h1>{title}</h1><p>{description}</p></div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
    {children}
  </section>
}

const statusClasses: Record<string, string> = {
  APPROVED: 'good', COMPLETED: 'good', MATCHED: 'good', ACTIVE: 'good', AVAILABLE: 'good',
  NEEDS_CLARIFICATION: 'warn', PENDING_APPROVAL: 'warn', PENDING: 'warn', LOW_STOCK: 'warn',
  REJECTED: 'bad', FAILED: 'bad', OUT_OF_STOCK: 'bad', CANCELLED: 'neutral', RECEIVED: 'neutral',
}
export function Status({ value }: { value: string }) {
  return <span className={'pill ' + (statusClasses[value] ?? 'neutral')}><i aria-hidden="true" />{label(value)}</span>
}

export function ErrorNotice({ error, retry }: { error: unknown; retry?: () => void }) {
  if (!error) return null
  const details = error instanceof ApiError ? error.details : null
  const shortages = details && typeof details === 'object' && 'items' in details && Array.isArray(details.items)
    ? details.items as { sku: string; name: string; available: number; required: number; active: boolean }[] : []
  return <div className="notice error" role="alert">
    <AlertCircle size={19} />
    <div><strong>{error instanceof Error ? error.message : 'The request could not be completed.'}</strong>
      {shortages.length > 0 && <ul>{shortages.map((item) =>
        <li key={item.sku}>{item.name} · {item.required} requested, {item.available} available{item.active ? '' : ' · inactive'}</li>)}</ul>}
    </div>
    {retry && <button className="button subtle compact" onClick={retry}>Retry</button>}
  </div>
}

export function Loading({ text = 'Loading workspace…' }: { text?: string }) {
  return <div className="empty" role="status"><LoaderCircle className="spinner" size={20} />{text}</div>
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty"><CircleDot size={19} />{children}</div>
}

export function AuditRows({ events }: { events: AuditEvent[] }) {
  return events.length ? <ol className="activity-list">{events.map((event) => {
    const base = { quotation: '/quotations/', enquiry: '/enquiries/', product: '/inventory/', customer: '/customers/' }[event.record_type]
    return <li key={event.id}>
      <span className={'activity-dot ' + (event.action.includes('BLOCKED') ? 'warning' : '')} />
      <div><strong>{label(event.action)}</strong><p>{event.details}</p><small>{event.actor_name} · {timeLabel(event.created_at)}</small></div>
      {base && <Link className="icon-button" to={base + event.record_id} aria-label={'Open ' + event.record_type}><ArrowRight size={16} /></Link>}
    </li>
  })}</ol> : <Empty>There’s no activity to show.</Empty>
}

