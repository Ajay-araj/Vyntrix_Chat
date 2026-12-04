import type { ReactNode } from 'react'
import { motion } from 'framer-motion'

/**
 * Pure black cinematic depth, perspective zoom, blur-to-focus, and off-white sweep transition.
 */
export function PageTransition({
  children,
  routeKey,
  className = '',
}: {
  children: ReactNode
  routeKey: string
  className?: string
}) {
  return (
    <motion.div
      key={routeKey}
      initial={{ opacity: 0, scale: 0.972, y: 14, filter: 'blur(8px)' }}
      animate={{ opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }}
      exit={{ opacity: 0, scale: 0.985, y: -8, filter: 'blur(5px)' }}
      transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
      style={{ perspective: 1400 }}
      className={`relative ${className}`}
    >
      <motion.span
        aria-hidden="true"
        initial={{ x: '-115%', opacity: 0.32 }}
        animate={{ x: '135%', opacity: 0 }}
        transition={{ duration: 0.58, ease: [0.22, 1, 0.36, 1] }}
        className="pointer-events-none fixed inset-y-0 left-0 z-40 w-56 bg-gradient-to-r from-transparent via-[#F2F2ED]/10 to-transparent blur-lg"
      />
      {children}
    </motion.div>
  )
}
