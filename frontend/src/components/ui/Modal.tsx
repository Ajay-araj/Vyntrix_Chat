import { useEffect } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { AlertTriangle, X } from 'lucide-react'
import { Button } from './Button'

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  maxWidth = 'max-w-lg',
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  children: ReactNode
  maxWidth?: string
}) {
  useEffect(() => {
    if (!open) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={title}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose()
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className={`surface-elevated max-h-[calc(100dvh-2rem)] w-full overflow-y-auto ${maxWidth} rounded-2xl border border-[#202020] p-6`}
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#202020] pb-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#F2F2ED]">{title}</h2>
                {description && <p className="mt-1 text-sm text-[#898989]">{description}</p>}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-[#898989] transition-colors hover:bg-[#202020] hover:text-[#F2F2ED]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-5">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm',
  tone = 'primary',
  loading = false,
  feedback,
}: {
  open: boolean
  onClose: () => void
  onConfirm: () => void
  title: string
  description: string
  confirmLabel?: string
  tone?: 'primary' | 'danger'
  loading?: boolean
  feedback?: ReactNode
}) {
  return (
    <Modal open={open} onClose={() => { if (!loading) onClose() }} title={title} maxWidth="max-w-md">
      <div className="flex items-start gap-3 rounded-xl border border-[#202020] bg-[#000000] p-3.5 text-sm text-[#F2F2ED]">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#F2F2ED]" aria-hidden="true" />
        <p className="leading-relaxed text-[#F2F2ED]">{description}</p>
      </div>
      {feedback && <div className="mt-3">{feedback}</div>}
      <div className="mt-5 flex justify-end gap-2.5">
        <Button variant="ghost" onClick={onClose} disabled={loading}>
          Cancel
        </Button>
        <Button variant={tone} onClick={onConfirm} loading={loading}>
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  )
}
