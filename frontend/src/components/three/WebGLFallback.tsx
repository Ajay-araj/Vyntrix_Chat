export function HeroOrbFallback() {
  return (
    <div
      aria-hidden="true"
      className="relative flex h-[340px] w-full items-center justify-center overflow-hidden sm:h-[440px]"
    >
      <div className="relative flex h-56 w-56 items-center justify-center rounded-full border border-[#202020] bg-[radial-gradient(circle_at_30%_25%,#202020_0%,#080808_55%,#000000_100%)] sm:h-68 sm:w-68">
        <div className="h-36 w-36 rounded-full border border-[#202020] bg-[#050505]" />
        <span className="absolute -right-3 top-10 h-6 w-6 rounded-full border border-[#202020] bg-[#F2F2ED]" />
        <span className="absolute -left-4 bottom-12 h-4 w-4 rounded-full bg-[#898989]" />
      </div>
    </div>
  )
}

export function AiOrbFallback({
  size = 44,
  active = false,
}: {
  size?: number
  active?: boolean
}) {
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size }}
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full border border-[#202020] bg-[radial-gradient(circle_at_30%_25%,#202020_0%,#050505_80%)] ${
        active ? 'animate-pulse border-[#F2F2ED]' : ''
      }`}
    >
      <span className="h-[40%] w-[40%] rounded-full border border-[#898989]/50 bg-[#111111]" />
    </span>
  )
}
