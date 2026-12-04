import type { ReactNode } from 'react'

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`surface-card rounded-2xl ${className}`}>{children}</section>
}

export function CardHeader({
  title,
  description,
  icon,
  action,
  className = '',
}: {
  title: ReactNode
  description?: ReactNode
  icon?: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <header className={`flex flex-wrap items-center justify-between gap-3 border-b border-[#202020] px-5 py-4 ${className}`}>
      <div className="flex min-w-0 items-center gap-3">
        {icon && (
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#202020] bg-[#202020]/70 text-[#F2F2ED]">
            {icon}
          </span>
        )}
        <div className="min-w-0">
          <h2 className="truncate font-display text-base font-semibold text-[#F2F2ED]">{title}</h2>
          {description && <p className="mt-0.5 text-xs text-[#898989]">{description}</p>}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </header>
  )
}

export function CardBody({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`p-5 ${className}`}>{children}</div>
}
