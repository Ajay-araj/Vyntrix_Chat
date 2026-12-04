import { useRef, useState } from 'react'
import type { MouseEvent, ReactNode } from 'react'
import { useReducedMotion } from '../../hooks/useEnvironment'

/**
 * Pure black & dark charcoal interactive surface with 3D perspective tilt, depth elevation, and off-white reflection.
 */
export function InteractiveCard({
  children,
  className = '',
  tiltIntensity = 3.5,
}: {
  children: ReactNode
  className?: string
  tiltIntensity?: number
}) {
  const ref = useRef<HTMLDivElement>(null)
  const reducedMotion = useReducedMotion()
  const [transform, setTransform] = useState('perspective(1000px) rotateX(0deg) rotateY(0deg)')
  const [glowPos, setGlowPos] = useState<{ x: number; y: number; active: boolean }>({
    x: 50,
    y: 50,
    active: false,
  })

  function handleMove(e: MouseEvent<HTMLDivElement>) {
    if (reducedMotion || !ref.current) return
    const rect = ref.current.getBoundingClientRect()
    const px = (e.clientX - rect.left) / rect.width
    const py = (e.clientY - rect.top) / rect.height
    const rotateY = (px - 0.5) * tiltIntensity * 2
    const rotateX = (0.5 - py) * tiltIntensity * 2
    setTransform(`perspective(1000px) rotateX(${rotateX.toFixed(2)}deg) rotateY(${rotateY.toFixed(2)}deg) translateZ(4px)`)
    setGlowPos({ x: px * 100, y: py * 100, active: true })
  }

  function handleLeave() {
    setTransform('perspective(1000px) rotateX(0deg) rotateY(0deg) translateZ(0px)')
    setGlowPos((prev) => ({ ...prev, active: false }))
  }

  return (
    <div
      ref={ref}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      style={{ transform }}
      className={`surface-card relative overflow-hidden rounded-2xl transition-[transform,border-color,box-shadow] duration-200 ease-out hover:border-[#898989]/80 ${className}`}
    >
      <div
        aria-hidden="true"
        style={{
          opacity: glowPos.active && !reducedMotion ? 1 : 0,
          background: `radial-gradient(380px circle at ${glowPos.x}% ${glowPos.y}%, rgba(242, 242, 237, 0.08), transparent 65%)`,
        }}
        className="pointer-events-none absolute inset-0 transition-opacity duration-300"
      />
      <div className="relative z-10 h-full">{children}</div>
    </div>
  )
}
