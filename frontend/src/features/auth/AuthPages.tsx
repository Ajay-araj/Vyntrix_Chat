import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { motion } from 'framer-motion'
import { ArrowRight, CheckCircle2, KeyRound, LockKeyhole, Store, UserPlus } from 'lucide-react'
import { authApi } from '../../api/auth.api'
import type { Account } from '../../api/client'
import { BackButton } from '../../components/ui/BackButton'
import { Brand } from '../../components/ui/Brand'
import { Button } from '../../components/ui/Button'
import { Field, Input } from '../../components/ui/Input'
import { ErrorNotice } from '../../components/ui/States'

function AuthShell({
  title,
  subtitle,
  icon,
  altAction,
  children,
}: {
  title: string
  subtitle: string
  icon: React.ReactNode
  altAction?: React.ReactNode
  children: React.ReactNode
}) {
  const words = title.trim().split(/\s+/)
  const lead = words.length > 1 ? words.slice(0, -1).join(' ') : ''
  const accent = words[words.length - 1] ?? title

  return (
    <div className="bg-obsidian-grid relative min-h-screen overflow-hidden bg-transparent text-[#F2F2ED]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-36 right-[-10%] h-[420px] w-[420px] rounded-full bg-[#F2F2ED]/[0.03] blur-[140px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-32 left-[-8%] h-[360px] w-[360px] rounded-full bg-[#F2F2ED]/[0.025] blur-[130px]"
      />

      <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-5 py-6">
        <div className="flex items-center gap-3">
          <BackButton fallbackTo="/" />
          <Brand />
        </div>
        <div className="flex items-center gap-2.5">{altAction}</div>
      </header>

      <main className="relative z-10 mx-auto flex max-w-6xl justify-center px-4 pb-16 pt-4 sm:pt-10">
        <motion.section
          initial={{ opacity: 0, y: 16, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          className="surface-elevated w-full max-w-[500px] rounded-2xl border border-[#202020] p-7 sm:p-9"
        >
          <div className="mb-5 inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#202020] bg-[#202020] text-[#F2F2ED]">
            {icon}
          </div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[#F2F2ED] sm:text-3xl">
            {lead && <span>{lead} </span>}
            <span className="font-serif-italic text-[1.15em] font-normal text-[#F2F2ED]">{accent}</span>
          </h1>
          <p className="mt-1.5 text-sm text-[#898989]">{subtitle}</p>
          <div className="mt-6">{children}</div>
        </motion.section>
      </main>
    </div>
  )
}

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
})

export function LoginPage({ onSuccess }: { onSuccess: (account: Account) => void }) {
  const [serverError, setServerError] = useState<unknown>()
  const [demoBusy, setDemoBusy] = useState(false)
  const optionsQuery = useQuery({
    queryKey: ['auth-options'],
    queryFn: ({ signal }) => authApi.options(signal),
    retry: false,
  })
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof loginSchema>>({ resolver: zodResolver(loginSchema) })

  const onSubmit = handleSubmit(async (values) => {
    setServerError(undefined)
    try {
      const account = await authApi.login(values)
      onSuccess(account)
    } catch (err) {
      setServerError(err)
    }
  })

  async function handleDemoLogin() {
    setDemoBusy(true)
    setServerError(undefined)
    try {
      const account = await authApi.loginDemo()
      onSuccess(account)
    } catch (err) {
      setServerError(err)
    } finally {
      setDemoBusy(false)
    }
  }

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to access your VYNTRIX workspace."
      icon={<LockKeyhole className="h-5 w-5" />}
      altAction={
        <Link to="/register">
          <Button variant="secondary" size="sm">
            Create business
          </Button>
        </Link>
      }
    >
      <form onSubmit={onSubmit} className="grid gap-4">
        <Field label="Email address" error={errors.email?.message}>
          <Input type="email" autoComplete="email" placeholder="owner@company.com" {...register('email')} />
        </Field>
        <Field label="Password" error={errors.password?.message}>
          <Input type="password" autoComplete="current-password" placeholder="••••••••••••" {...register('password')} />
        </Field>

        <div className="flex items-center justify-between text-xs">
          <Link to="/forgot-password" className="text-[#F2F2ED] hover:underline">
            Forgot password?
          </Link>
          <Link to="/register/customer" className="text-[#898989] hover:text-[#F2F2ED] hover:underline">
            Customer sign up
          </Link>
        </div>

        <ErrorNotice error={serverError} />

        <Button type="submit" variant="primary" size="lg" loading={isSubmitting} className="mt-1 w-full">
          Sign in <ArrowRight className="h-4 w-4" />
        </Button>

        {optionsQuery.data?.demo_available && (
          <Button
            type="button"
            variant="secondary"
            size="lg"
            loading={demoBusy}
            onClick={() => void handleDemoLogin()}
            className="w-full"
          >
            Try Demo Workspace
          </Button>
        )}
      </form>
    </AuthShell>
  )
}

const businessRegisterSchema = z.object({
  name: z.string().min(2, 'Enter your full name').max(120),
  email: z.string().email('Enter a valid email address').max(254),
  password: z.string().min(12, 'Password must be at least 12 characters').max(128),
  businessName: z.string().min(2, 'Business name is required').max(160),
  businessType: z.string().max(80).optional(),
  currency: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{3}$/, 'Use a 3-letter currency code (e.g. INR)'),
})

export function BusinessRegisterPage({ onSuccess }: { onSuccess: (account: Account) => void }) {
  const [serverError, setServerError] = useState<unknown>()
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof businessRegisterSchema>>({
    resolver: zodResolver(businessRegisterSchema),
    defaultValues: { currency: 'INR' },
  })

  const onSubmit = handleSubmit(async (values) => {
    setServerError(undefined)
    try {
      const account = await authApi.registerBusiness({
        name: values.name,
        email: values.email,
        password: values.password,
        currency: values.currency.toUpperCase(),
        business: {
          name: values.businessName,
          business_type: values.businessType?.trim() || null,
        },
      })
      onSuccess(account)
    } catch (err) {
      setServerError(err)
    }
  })

  return (
    <AuthShell
      title="Create business workspace"
      subtitle="Launch an isolated tenant for your catalogue, inventory, staff, and quotations."
      icon={<Store className="h-5 w-5" />}
      altAction={
        <Link to="/login">
          <Button variant="secondary" size="sm">
            Sign in
          </Button>
        </Link>
      }
    >
      <form onSubmit={onSubmit} className="grid gap-4">
        <Field label="Owner full name" error={errors.name?.message}>
          <Input autoComplete="name" placeholder="Ananya Rao" {...register('name')} />
        </Field>
        <Field label="Work email" error={errors.email?.message}>
          <Input type="email" autoComplete="email" placeholder="ananya@enterprise.in" {...register('email')} />
        </Field>
        <Field label="Password" hint="Minimum 12 characters" error={errors.password?.message}>
          <Input type="password" autoComplete="new-password" {...register('password')} />
        </Field>
        <Field label="Business name" error={errors.businessName?.message}>
          <Input autoComplete="organization" placeholder="Suvarna Hardware & Electricals" {...register('businessName')} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Business type" hint="Optional" error={errors.businessType?.message}>
            <Input placeholder="Wholesale & Retail" {...register('businessType')} />
          </Field>
          <Field label="Currency" error={errors.currency?.message}>
            <Input maxLength={3} className="uppercase" {...register('currency')} />
          </Field>
        </div>

        <ErrorNotice error={serverError} />

        <Button type="submit" variant="primary" size="lg" loading={isSubmitting} className="mt-1 w-full">
          Create workspace <ArrowRight className="h-4 w-4" />
        </Button>

        <p className="text-center text-xs text-[#898989]">
          <Link to="/register/customer" className="text-[#F2F2ED] underline decoration-[#898989] underline-offset-4">
            Register as a customer
          </Link>
        </p>
      </form>
    </AuthShell>
  )
}

const customerRegisterSchema = z.object({
  name: z.string().min(2, 'Enter your full name').max(120),
  email: z.string().email('Enter a valid email address').max(254),
  phone: z.string().max(40).optional(),
  password: z.string().min(12, 'Password must be at least 12 characters').max(128),
})

export function CustomerRegisterPage({ onSuccess }: { onSuccess: (account: Account) => void }) {
  const [serverError, setServerError] = useState<unknown>()
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof customerRegisterSchema>>({ resolver: zodResolver(customerRegisterSchema) })

  const onSubmit = handleSubmit(async (values) => {
    setServerError(undefined)
    try {
      const account = await authApi.registerCustomer({
        name: values.name,
        email: values.email,
        phone: values.phone?.trim() || null,
        password: values.password,
      })
      onSuccess(account)
    } catch (err) {
      setServerError(err)
    }
  })

  return (
    <AuthShell
      title="Customer registration"
      subtitle="Create a personal VYNTRIX account and manage your contact details."
      icon={<UserPlus className="h-5 w-5" />}
      altAction={
        <Link to="/login">
          <Button variant="secondary" size="sm">
            Sign in
          </Button>
        </Link>
      }
    >
      <form onSubmit={onSubmit} className="grid gap-4">
        <Field label="Full name" error={errors.name?.message}>
          <Input autoComplete="name" placeholder="Karthik Shetty" {...register('name')} />
        </Field>
        <Field label="Email address" error={errors.email?.message}>
          <Input type="email" autoComplete="email" placeholder="karthik@example.com" {...register('email')} />
        </Field>
        <Field label="Phone number" hint="Optional" error={errors.phone?.message}>
          <Input type="tel" autoComplete="tel" placeholder="+91 98XXXXXXXX" {...register('phone')} />
        </Field>
        <Field label="Password" hint="Minimum 12 characters" error={errors.password?.message}>
          <Input type="password" autoComplete="new-password" {...register('password')} />
        </Field>

        <ErrorNotice error={serverError} />

        <Button type="submit" variant="primary" size="lg" loading={isSubmitting} className="mt-1 w-full">
          Create customer account <ArrowRight className="h-4 w-4" />
        </Button>
      </form>
    </AuthShell>
  )
}

const forgotSchema = z.object({
  email: z.string().email('Enter your account email address'),
})

export function ForgotPasswordPage() {
  const [serverError, setServerError] = useState<unknown>()
  const [sentMessage, setSentMessage] = useState('')
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof forgotSchema>>({ resolver: zodResolver(forgotSchema) })

  const onSubmit = handleSubmit(async ({ email }) => {
    setServerError(undefined)
    try {
      const res = await authApi.forgotPassword(email)
      setSentMessage(res.message || 'If an account matches this email, password reset instructions have been sent.')
    } catch (err) {
      setServerError(err)
    }
  })

  return (
    <AuthShell
      title="Forgot password"
      subtitle="Request a secure password reset link for your workspace account."
      icon={<KeyRound className="h-5 w-5" />}
      altAction={
        <Link to="/login">
          <Button variant="secondary" size="sm">
            Back to sign in
          </Button>
        </Link>
      }
    >
      {sentMessage ? (
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-[#202020] bg-[#000000] p-4 text-sm text-[#F2F2ED]">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
            <p>{sentMessage}</p>
          </div>
          <Link to="/reset-password" className="block">
            <Button variant="secondary" className="w-full">
              Enter reset token
            </Button>
          </Link>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="grid gap-4">
          <Field label="Account email" error={errors.email?.message}>
            <Input type="email" autoComplete="email" placeholder="you@company.com" {...register('email')} />
          </Field>
          <ErrorNotice error={serverError} />
          <Button type="submit" variant="primary" size="lg" loading={isSubmitting} className="w-full">
            Send reset link
          </Button>
        </form>
      )}
    </AuthShell>
  )
}

const resetSchema = z
  .object({
    token: z.string().min(8, 'Reset token is required'),
    password: z.string().min(12, 'Password must be at least 12 characters').max(128),
    confirmPassword: z.string().min(12, 'Confirm your new password'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  })

export function ResetPasswordPage() {
  const [params] = useSearchParams()
  const [serverError, setServerError] = useState<unknown>()
  const [doneMessage, setDoneMessage] = useState('')
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof resetSchema>>({
    resolver: zodResolver(resetSchema),
    defaultValues: { token: params.get('token') ?? '' },
  })

  const onSubmit = handleSubmit(async (values) => {
    setServerError(undefined)
    try {
      const res = await authApi.resetPassword({ token: values.token, password: values.password })
      setDoneMessage(res.message || 'Your password has been updated. You can now sign in.')
    } catch (err) {
      setServerError(err)
    }
  })

  return (
    <AuthShell
      title="Reset password"
      subtitle="Set a strong new password for your VYNTRIX CHAT account."
      icon={<KeyRound className="h-5 w-5" />}
      altAction={
        <Link to="/login">
          <Button variant="secondary" size="sm">
            Sign in
          </Button>
        </Link>
      }
    >
      {doneMessage ? (
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-[#202020] bg-[#000000] p-4 text-sm text-[#F2F2ED]">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
            <p>{doneMessage}</p>
          </div>
          <Link to="/login" className="block">
            <Button variant="primary" className="w-full">
              Continue to sign in
            </Button>
          </Link>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="grid gap-4">
          <Field label="Reset token" error={errors.token?.message}>
            <Input placeholder="Paste reset token" {...register('token')} />
          </Field>
          <Field label="New password" hint="Minimum 12 characters" error={errors.password?.message}>
            <Input type="password" autoComplete="new-password" {...register('password')} />
          </Field>
          <Field label="Confirm password" error={errors.confirmPassword?.message}>
            <Input type="password" autoComplete="new-password" {...register('confirmPassword')} />
          </Field>
          <ErrorNotice error={serverError} />
          <Button type="submit" variant="primary" size="lg" loading={isSubmitting} className="w-full">
            Update password
          </Button>
        </form>
      )}
    </AuthShell>
  )
}
