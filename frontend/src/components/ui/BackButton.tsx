import { ArrowLeft } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'

export function BackButton({
  fallbackTo = '/',
  className = '',
}: {
  fallbackTo?: string
  className?: string
}) {
  const navigate = useNavigate()
  const location = useLocation()

  const historyIndex =
    typeof window !== 'undefined' && typeof (window.history.state as { idx?: unknown } | null)?.idx === 'number'
      ? ((window.history.state as { idx: number }).idx)
      : 0
  const canGoBack = historyIndex > 0
  const atFallback = location.pathname === fallbackTo
  const disabled = !canGoBack && atFallback

  function handleBack() {
    if (canGoBack) {
      navigate(-1)
      return
    }
    if (!atFallback) {
      navigate(fallbackTo)
    }
  }

  return (
    <button
      type="button"
      onClick={handleBack}
      disabled={disabled}
      aria-label="Go back"
      title={disabled ? 'Already at start page' : 'Go back one step'}
      className={`inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#202020] bg-[#111111] px-2.5 text-xs font-medium text-[#F2F2ED] transition-colors hover:border-[#898989] hover:bg-[#1a1a1a] disabled:cursor-not-allowed disabled:opacity-40 ${className}`}
    >
      <ArrowLeft className="h-3.5 w-3.5" />
      <span className="hidden sm:inline">Back</span>
    </button>
  )
}
