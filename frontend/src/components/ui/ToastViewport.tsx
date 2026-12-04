import { AnimatePresence, motion } from 'framer-motion'
import { CheckCircle2, Info, AlertTriangle, XCircle, X } from 'lucide-react'
import { useToast } from '../../hooks/useToast'
import type { ToastVariant } from '../../hooks/useToast'

const styles: Record<ToastVariant, string> = {
  info: 'border-[#202020] bg-[#111111]/95 text-[#F2F2ED]',
  success: 'border-[#898989]/60 bg-[#111111]/95 text-[#F2F2ED]',
  warning: 'border-[#898989]/60 bg-[#202020]/95 text-[#F2F2ED]',
  error: 'border-[#F2F2ED]/60 bg-[#000000]/95 text-[#F2F2ED]',
}

const icons: Record<ToastVariant, typeof Info> = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: XCircle,
}

export function ToastViewport() {
  const { toasts, dismiss } = useToast()

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-5 right-5 z-50 flex w-[min(92vw,360px)] flex-col gap-2.5"
    >
      <AnimatePresence>
        {toasts.map((toast) => {
          const Icon = icons[toast.variant]
          return (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={{ duration: 0.2 }}
              className={`pointer-events-auto flex items-start gap-3 rounded-xl border p-3.5 shadow-2xl backdrop-blur-xl ${styles[toast.variant]}`}
            >
              <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[#F2F2ED]" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{toast.title}</p>
                {toast.description && <p className="mt-0.5 text-xs text-[#898989]">{toast.description}</p>}
              </div>
              <button
                type="button"
                onClick={() => dismiss(toast.id)}
                aria-label="Dismiss notification"
                className="rounded-md p-1 text-[#898989] hover:bg-[#202020] hover:text-[#F2F2ED]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          )
        })}
      </AnimatePresence>
    </div>
  )
}
