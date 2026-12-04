import { Link } from 'react-router-dom'

export function Brand({ to = '/', compact = false }: { to?: string; compact?: boolean }) {
  return (
    <Link
      to={to}
      className="group inline-flex items-center gap-3 whitespace-nowrap focus-visible:outline-none"
      aria-label="VYNTRIX CHAT home"
    >
      <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#202020] bg-[#111111] transition-colors duration-200 group-hover:border-[#898989]">
        <span
          className="h-3 w-3 rounded-full bg-[#F2F2ED] transition-transform duration-200 group-hover:scale-110"
          aria-hidden="true"
        />
      </span>
      {!compact && (
        <span className="flex items-baseline gap-1.5 font-display text-base font-semibold tracking-[0.14em] text-[#F2F2ED]">
          <span>VYNTRIX</span>
          <span className="font-serif-italic text-lg font-normal tracking-normal text-[#898989]">
            Chat
          </span>
        </span>
      )}
    </Link>
  )
}
