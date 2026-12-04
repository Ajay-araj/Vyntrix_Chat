import type { ReactNode } from 'react'

export interface TabOption<T extends string> {
  value: T
  label: string
  badge?: string | number
  icon?: ReactNode
}

export function Tabs<T extends string>({
  options,
  value,
  onChange,
  className = '',
}: {
  options: TabOption<T>[]
  value: T
  onChange: (value: T) => void
  className?: string
}) {
  return (
    <div
      role="tablist"
      className={`inline-flex flex-wrap items-center gap-1 rounded-xl border border-[#202020] bg-[#050505] p-1 ${className}`}
    >
      {options.map((tab) => {
        const active = tab.value === value
        return (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.value)}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-all ${
              active
                ? 'bg-[#F2F2ED] text-[#000000]'
                : 'text-[#898989] hover:bg-[#111111] hover:text-[#F2F2ED]'
            }`}
          >
            {tab.icon}
            <span>{tab.label}</span>
            {tab.badge !== undefined && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                  active ? 'bg-[#000000]/15 text-[#000000]' : 'bg-[#111111] text-[#898989]'
                }`}
              >
                {tab.badge}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
