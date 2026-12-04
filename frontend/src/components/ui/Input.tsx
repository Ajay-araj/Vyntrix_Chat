import { forwardRef } from 'react'
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react'

interface FieldWrapperProps {
  label: string
  hint?: string
  error?: string
  children: ReactNode
  htmlFor?: string
}

export function Field({ label, hint, error, children, htmlFor }: FieldWrapperProps) {
  return (
    <label htmlFor={htmlFor} className="grid gap-1.5 text-sm">
      <span className="flex items-center justify-between gap-2 text-xs font-medium tracking-wide text-[#F2F2ED]">
        <span>{label}</span>
        {hint && <span className="font-mono-num text-[11px] font-normal text-[#898989]">{hint}</span>}
      </span>
      {children}
      {error && (
        <span role="alert" className="text-xs text-[#F2F2ED] underline decoration-[#898989] underline-offset-4">
          {error}
        </span>
      )}
    </label>
  )
}

const baseInput =
  'w-full rounded-xl border border-[#202020] bg-[#050505] px-3.5 py-2.5 text-sm text-[#F2F2ED] placeholder:text-[#898989]/70 transition-colors duration-150 focus:border-[#F2F2ED]/70 focus:outline-none focus:ring-1 focus:ring-[#F2F2ED]/25 disabled:opacity-50'

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  ({ className = '', ...props }, ref) => <input ref={ref} className={`${baseInput} ${className}`} {...props} />,
)
Input.displayName = 'Input'

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className = '', ...props }, ref) => (
    <textarea ref={ref} className={`${baseInput} min-h-[96px] resize-y leading-relaxed ${className}`} {...props} />
  ),
)
Textarea.displayName = 'Textarea'

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className = '', children, ...props }, ref) => (
    <select ref={ref} className={`${baseInput} bg-[#050505] ${className}`} {...props}>
      {children}
    </select>
  ),
)
Select.displayName = 'Select'
