import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { AnimatePresence, MotionConfig } from 'framer-motion'
import { ArrowUpRight } from 'lucide-react'
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { authApi } from './api/auth.api'
import { ApiError } from './api/client'
import type { Account } from './api/client'
import { dashboardApi } from './api/dashboard.api'
import { settingsApi } from './api/settings.api'
import { AppShell } from './components/layout/AppShell'
import { PageTransition } from './components/motion/PageTransition'
import { Button } from './components/ui/Button'
import { Card } from './components/ui/Card'
import { EmptyState, ErrorNotice, LoadingState } from './components/ui/States'
import { ToastViewport } from './components/ui/ToastViewport'
import {
  BusinessRegisterPage,
  CustomerRegisterPage,
  ForgotPasswordPage,
  LoginPage,
  ResetPasswordPage,
} from './features/auth/AuthPages'
import { ProfilePage } from './features/auth/ProfilePage'
import { CataloguePage } from './features/catalogue/CataloguePage'
import { AiChatPage } from './features/chat/AiChatPage'
import {
  CustomerEnquiriesPage,
  CustomerOrdersPage,
  CustomerQuotationsPage,
  CustomerSearchPage,
  CustomerShopsPage,
} from './features/customer/CustomerPortal'
import { CustomersPage } from './features/customers/CustomersPage'
import { DashboardPage } from './features/dashboard/DashboardPage'
import { EnquiriesPage } from './features/enquiries/EnquiriesPage'
import { FollowUpsPage } from './features/followups/FollowUpsPage'
import { InventoryPage } from './features/inventory/InventoryPage'
import { LandingPage } from './features/landing/LandingPage'
import { ActivityPage } from './features/overview/ActivityPage'
import { QuotationsPage } from './features/quotations/QuotationsPage'
import { SettingsPage } from './features/settings/SettingsPage'
import { ToastProvider } from './hooks/useToast'

const CinematicLoader = lazy(() => import('./components/three/CinematicLoader'))
const GlobalBackground3D = lazy(() => import('./components/three/GlobalBackground3D'))

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => {
        if (error instanceof ApiError && (error.status === 401 || error.status === 403 || error.status === 404)) {
          return false
        }
        return failureCount < 1
      },
    },
  },
})

function AuthenticatedWorkspace({
  account,
  onAccountUpdate,
  onLogout,
}: {
  account: Account
  onAccountUpdate: (account: Account) => void
  onLogout: () => Promise<void>
}) {
  const location = useLocation()
  const sectionKey = '/' + (location.pathname.split('/')[1] || '')
  const isCustomer = account.role === 'customer'
  const isOwner = account.role === 'owner'

  const businessQuery = useQuery({
    queryKey: ['business'],
    queryFn: ({ signal }) => settingsApi.getBusiness(signal),
    enabled: !isCustomer,
  })

  const dashAlertsQuery = useQuery({
    queryKey: ['dashboard'],
    queryFn: ({ signal }) => dashboardApi.get(signal),
    enabled: !isCustomer,
  })

  const alertsCount = dashAlertsQuery.data
    ? dashAlertsQuery.data.low_stock_products +
      dashAlertsQuery.data.pending_quotations +
      dashAlertsQuery.data.pending_follow_ups
    : 0

  return (
    <AppShell
      account={account}
      business={businessQuery.data}
      alertsCount={alertsCount}
      onLogout={onLogout}
    >
      <AnimatePresence mode="wait">
        <PageTransition routeKey={sectionKey}>
          {isCustomer ? (
            <Routes location={location}>
              <Route path="/" element={<CustomerSearchPage />} />
              <Route path="/chat" element={<AiChatPage account={account} />} />
              <Route path="/shops" element={<CustomerShopsPage />} />
              <Route path="/enquiries" element={<CustomerEnquiriesPage account={account} />} />
              <Route path="/quotations" element={<CustomerQuotationsPage />} />
              <Route path="/orders" element={<CustomerOrdersPage />} />
              <Route path="/profile" element={<ProfilePage account={account} onUpdated={onAccountUpdate} />} />
              <Route path="/login" element={<Navigate to="/" replace />} />
              <Route path="/register" element={<Navigate to="/" replace />} />
              <Route path="*" element={<NotFoundView />} />
            </Routes>
          ) : (
            <Routes location={location}>
              <Route path="/" element={<DashboardPage account={account} />} />
              <Route path="/dashboard" element={<Navigate to="/" replace />} />
              <Route path="/chat" element={<AiChatPage account={account} />} />
              <Route path="/catalogue/:id?" element={<CataloguePage currency={businessQuery.data?.currency} owner={isOwner} />} />
              <Route path="/inventory/:id?" element={<InventoryPage currency={businessQuery.data?.currency} owner={isOwner} />} />
              <Route path="/customers/:id?" element={<CustomersPage owner={isOwner} />} />
              <Route path="/enquiries/:id?" element={<EnquiriesPage business={businessQuery.data} owner={isOwner} />} />
              <Route path="/quotations/:id?" element={<QuotationsPage business={businessQuery.data} owner={isOwner} />} />
              <Route path="/follow-ups" element={<FollowUpsPage />} />
              <Route path="/activity" element={<ActivityPage />} />
              <Route
                path="/settings"
                element={
                  <SettingsPage
                    business={businessQuery.data}
                    error={businessQuery.error}
                    reload={() => void businessQuery.refetch()}
                    owner={isOwner}
                  />
                }
              />
              <Route path="/profile" element={<ProfilePage account={account} onUpdated={onAccountUpdate} />} />
              <Route path="/login" element={<Navigate to="/" replace />} />
              <Route path="/register" element={<Navigate to="/" replace />} />
              <Route path="*" element={<NotFoundView />} />
            </Routes>
          )}
        </PageTransition>
      </AnimatePresence>
    </AppShell>
  )
}

function NotFoundView() {
  return (
    <Card>
      <EmptyState
        title="Page not found"
        description="The workspace page you requested does not exist or is restricted for your role."
        action={
          <Link to="/">
            <Button variant="primary" size="sm">
              Return home <ArrowUpRight className="h-3.5 w-3.5" />
            </Button>
          </Link>
        }
      />
    </Card>
  )
}

function RouterRoot() {
  const location = useLocation()
  const navigate = useNavigate()
  const [account, setAccount] = useState<Account | null>()
  const [bootstrapError, setBootstrapError] = useState<unknown>()
  const [reloadTick, setReloadTick] = useState(0)

  const [showIntro, setShowIntro] = useState(true)

  const completeIntro = useCallback(() => {
    setShowIntro(false)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    authApi
      .me(controller.signal)
      .then((session) => {
        if (!controller.signal.aborted) {
          setAccount(session)
        }
      })
      .catch((failure: unknown) => {
        if (controller.signal.aborted) return
        if (failure instanceof ApiError && failure.code === 'authentication_required') {
          setAccount(null)
        } else {
          setBootstrapError(failure)
          setShowIntro(false)
        }
      })
    return () => controller.abort()
  }, [reloadTick])

  useEffect(() => {
    function onExpired() {
      setAccount(null)
      queryClient.clear()
      navigate('/login', { replace: true })
    }
    window.addEventListener('vyntrix:session-expired', onExpired)
    return () => window.removeEventListener('vyntrix:session-expired', onExpired)
  }, [navigate])

  function handleSignedIn(session: Account) {
    queryClient.clear()
    setShowIntro(false)
    setAccount(session)
    navigate('/', { replace: true })
  }

  async function handleLogout() {
    await authApi.logout()
    queryClient.clear()
    setAccount(null)
    navigate('/login', { replace: true })
  }

  const content = bootstrapError ? (
    <div className="mx-auto max-w-xl p-6">
      <ErrorNotice
        error={bootstrapError}
        retry={() => {
          setBootstrapError(undefined)
          setReloadTick((n) => n + 1)
        }}
      />
    </div>
  ) : account === undefined ? (
    <div className="flex min-h-screen items-center justify-center">
      <LoadingState text="Checking your Vyntrix session…" />
    </div>
  ) : account ? (
    <AuthenticatedWorkspace
      key={account.id}
      account={account}
      onAccountUpdate={setAccount}
      onLogout={handleLogout}
    />
  ) : (
    <AnimatePresence mode="wait">
      <PageTransition routeKey={location.pathname}>
        <Routes location={location}>
          <Route
            path="/"
            element={<LandingPage onSuccess={handleSignedIn} onReplayIntro={() => setShowIntro(true)} />}
          />
          <Route path="/login" element={<LoginPage onSuccess={handleSignedIn} />} />
          <Route path="/register" element={<BusinessRegisterPage onSuccess={handleSignedIn} />} />
          <Route path="/register/customer" element={<CustomerRegisterPage onSuccess={handleSignedIn} />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      </PageTransition>
    </AnimatePresence>
  )

  return (
    <div className="relative min-h-screen bg-[#000000] text-[#F2F2ED]">
      <Suspense fallback={<div className="fixed inset-0 z-0 bg-[#000000]" aria-hidden="true" />}>
        <GlobalBackground3D pathname={location.pathname} />
      </Suspense>

      {showIntro && (
        <Suspense fallback={<div className="fixed inset-0 z-50 bg-[#000000]" aria-hidden="true" />}>
          <CinematicLoader active={showIntro} appReady={account !== undefined} onComplete={completeIntro} />
        </Suspense>
      )}

      <div className="relative z-10 min-h-screen">{content}</div>
    </div>
  )
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user">
        <ToastProvider>
          <BrowserRouter>
            <RouterRoot />
            <ToastViewport />
          </BrowserRouter>
        </ToastProvider>
      </MotionConfig>
    </QueryClientProvider>
  )
}
