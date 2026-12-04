import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { LoaderCircle } from 'lucide-react'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline'
export type ButtonSize = 'sm' | 'md' | 'lg'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
  icon?: ReactNode
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-[#F2F2ED] text-[#000000] border-[#F2F2ED] hover:bg-[#FFFFFF] hover:border-[#FFFFFF] shadow-[0_10px_28px_-12px_rgba(242,242,237,0.45)] font-semibold',
  secondary:
    'bg-[#111111] text-[#F2F2ED] border-[#202020] hover:border-[#898989] hover:bg-[#202020]',
  outline:
    'bg-transparent text-[#F2F2ED] border-[#202020] hover:border-[#F2F2ED]/60 hover:bg-[#111111]',
  ghost:
    'bg-transparent text-[#898989] border-transparent hover:text-[#F2F2ED] hover:bg-[#111111]',
  danger:
    'bg-[#202020] text-[#F2F2ED] border-[#898989]/70 hover:border-[#F2F2ED] hover:bg-[#111111]',
}

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'min-h-[34px] px-3.5 py-1.5 text-xs rounded-xl gap-1.5',
  md: 'min-h-[40px] px-4 py-2 text-sm rounded-xl gap-2',
  lg: 'min-h-[48px] px-6 py-3 text-sm rounded-xl gap-2.5',
}

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  icon,
  children,
  className = '',
  disabled,
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`group relative inline-flex items-center justify-center overflow-hidden border font-medium transition-all duration-200 hover:-translate-y-[1px] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 active:scale-[0.975] ${variantClasses[variant]} ${sizeClasses[size]} ${className}`}
      {...props}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-[#F2F2ED]/20 to-transparent transition-transform duration-700 group-hover:translate-x-full"
      />
      <span className="relative z-10 inline-flex items-center gap-2">
        {loading ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> : icon}
        {children}
      </span>
    </button>
  )
}

export const PremiumButton = Button
