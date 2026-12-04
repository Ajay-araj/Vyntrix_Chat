import type { ReactNode } from 'react'
import { formatLabel } from '../../lib/format'

export type BadgeTone = 'accent' | 'good' | 'warn' | 'bad' | 'neutral'

const toneClasses: Record<BadgeTone, string> = {
  accent: 'bg-[#F2F2ED] text-[#000000] border-[#F2F2ED]',
  good: 'bg-[#F2F2ED]/12 text-[#F2F2ED] border-[#F2F2ED]/35',
  warn: 'bg-[#202020] text-[#F2F2ED] border-[#898989]/45',
  bad: 'bg-[#050505] text-[#F2F2ED] border-[#F2F2ED]/70',
  neutral: 'bg-[#111111] text-[#898989] border-[#202020]',
}

export function Badge({
  children,
  tone = 'neutral',
  className = '',
}: {
  children: ReactNode
  tone?: BadgeTone
  className?: string
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-wide ${toneClasses[tone]} ${className}`}
    >
      {children}
    </span>
  )
}

const statusToneMap: Record<string, BadgeTone> = {
  APPROVED: 'good',
  COMPLETED: 'good',
  MATCHED: 'good',
  ACTIVE: 'good',
  AVAILABLE: 'good',
  READY: 'good',
  ACCEPTED: 'good',
  SUCCEEDED: 'good',
  VERIFIED: 'good',
  NEEDS_CLARIFICATION: 'warn',
  PENDING_APPROVAL: 'warn',
  PENDING: 'warn',
  LOW_STOCK: 'warn',
  INITIATED: 'warn',
  VERIFICATION_PENDING: 'warn',
  CHANGES_REQUESTED: 'warn',
  REJECTED: 'bad',
  FAILED: 'bad',
  OUT_OF_STOCK: 'bad',
  INACTIVE: 'neutral',
  CANCELLED: 'neutral',
  RECEIVED: 'neutral',
  REFUNDED: 'neutral',
}

export function StatusPill({ value }: { value: string }) {
  const tone = statusToneMap[value] ?? 'neutral'
  return (
    <Badge tone={tone}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      {formatLabel(value)}
    </Badge>
  )
}
