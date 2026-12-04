import type { ReactNode } from 'react'

export function PageHeader({
  title,
  description,
  actions,
  badge,
  eyebrow,
}: {
  title: string
  description?: string
  actions?: ReactNode
  badge?: ReactNode
  eyebrow?: string
}) {
  const words = title.trim().split(/\s+/)
  const lead = words.length > 1 ? words.slice(0, -1).join(' ') : ''
  const accentWord = words[words.length - 1] ?? title

  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-5 border-b border-[#202020] pb-6">
      <div className="min-w-0">
        {eyebrow && (
          <p className="mb-1.5 font-mono-num text-[11px] uppercase tracking-[0.2em] text-[#898989]">
            {eyebrow}
          </p>
        )}
        <div className="flex flex-wrap items-baseline gap-3">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#F2F2ED] sm:text-3xl">
            {lead && <span>{lead} </span>}
            <span className="font-serif-italic text-[1.15em] font-normal tracking-normal text-[#F2F2ED]">
              {accentWord}
            </span>
          </h1>
          {badge}
        </div>
        {description && <p className="mt-1.5 max-w-2xl text-sm text-[#898989]">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2.5">{actions}</div>}
    </header>
  )
}
