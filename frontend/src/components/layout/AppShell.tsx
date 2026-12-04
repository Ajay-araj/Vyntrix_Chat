import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  Bell,
  Boxes,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock3,
  Compass,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  MessageSquare,
  Package,
  Search,
  Settings2,
  ShoppingBag,
  Sparkles,
  Store,
  UserCircle2,
  UsersRound,
  X,
} from 'lucide-react'
import type { Account, Business } from '../../api/client'
import { getInitials } from '../../lib/format'
import { Badge } from '../ui/Badge'
import { Brand } from '../ui/Brand'

interface NavItem {
  to: string
  label: string
  icon: typeof LayoutDashboard
  end?: boolean
}

const ownerNav: NavItem[] = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/chat', label: 'AI Studio', icon: Sparkles },
  { to: '/enquiries', label: 'Enquiries', icon: MessageSquare },
  { to: '/quotations', label: 'Quotations', icon: ClipboardList },
  { to: '/catalogue', label: 'Catalogue', icon: Package },
  { to: '/inventory', label: 'Inventory', icon: Boxes },
  { to: '/customers', label: 'Customers', icon: UsersRound },
  { to: '/follow-ups', label: 'Follow-ups', icon: Clock3 },
  { to: '/activity', label: 'Activity Log', icon: ListChecks },
  { to: '/settings', label: 'Settings', icon: Settings2 },
]

const staffNav: NavItem[] = [
  { to: '/', label: 'Workspace', icon: LayoutDashboard, end: true },
  { to: '/chat', label: 'AI Studio', icon: Sparkles },
  { to: '/enquiries', label: 'Enquiries', icon: MessageSquare },
  { to: '/quotations', label: 'Quotations', icon: ClipboardList },
  { to: '/catalogue', label: 'Catalogue', icon: Package },
  { to: '/inventory', label: 'Inventory', icon: Boxes },
  { to: '/customers', label: 'Customers', icon: UsersRound },
  { to: '/follow-ups', label: 'Follow-ups', icon: Clock3 },
  { to: '/activity', label: 'Activity Log', icon: ListChecks },
]

const customerNav: NavItem[] = [
  { to: '/', label: 'Discover', icon: Compass, end: true },
  { to: '/chat', label: 'AI Concierge', icon: Sparkles },
  { to: '/shops', label: 'Nearby Shops', icon: Store },
  { to: '/enquiries', label: 'My Enquiries', icon: MessageSquare },
  { to: '/quotations', label: 'My Quotations', icon: ClipboardList },
  { to: '/orders', label: 'My Orders', icon: ShoppingBag },
  { to: '/profile', label: 'Profile', icon: UserCircle2 },
]

function getPageContext(pathname: string, navItems: NavItem[]) {
  if (pathname === '/') {
    return { title: navItems[0]?.label ?? 'Overview', crumbs: ['Workspace', navItems[0]?.label ?? 'Overview'] }
  }
  const segments = pathname.split('/').filter(Boolean)
  const matched = navItems.find((item) => item.to !== '/' && pathname.startsWith(item.to))
  if (matched) {
    return {
      title: matched.label,
      crumbs: segments.length > 1 ? [matched.label, `#${segments[1]}`] : ['Workspace', matched.label],
    }
  }
  const last = segments[segments.length - 1] ?? 'Workspace'
  return { title: last, crumbs: ['Workspace', ...segments] }
}

const todayFormatted = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
}).format(new Date())

export function AppShell({
  account,
  business,
  alertsCount = 0,
  onLogout,
  children,
}: {
  account: Account
  business?: Business
  alertsCount?: number
  onLogout: () => Promise<void>
  children: ReactNode
}) {
  const location = useLocation()
  const navigate = useNavigate()
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [profileMenuOpen, setProfileMenuOpen] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const [quickQuery, setQuickQuery] = useState('')
  const [signingOut, setSigningOut] = useState(false)

  const navItems =
    account.role === 'customer' ? customerNav : account.role === 'owner' ? ownerNav : staffNav
  const roleLabel =
    account.role === 'owner' ? 'Business Owner' : account.role === 'staff' ? 'Operations Staff' : 'Customer'
  const pageContext = getPageContext(location.pathname, navItems)
  const initials = getInitials(account.name)

  async function handleLogout() {
    setSigningOut(true)
    try {
      await onLogout()
    } finally {
      setSigningOut(false)
    }
  }

  function handleQuickSearch(e: FormEvent) {
    e.preventDefault()
    const trimmed = quickQuery.trim()
    if (!trimmed) return
    const target = account.role === 'customer' ? '/shops' : '/enquiries'
    navigate(target)
    setQuickQuery('')
  }

  const railContent = (isMobile: boolean) => (
    <div className="flex h-full flex-col justify-between px-3 py-5">
      <div>
        <div className={`mb-5 flex items-center ${collapsed && !isMobile ? 'justify-center' : 'justify-between px-1.5'}`}>
          <Brand compact={collapsed && !isMobile} />
          {!isMobile && (
            <button
              type="button"
              onClick={() => setCollapsed((prev) => !prev)}
              aria-label={collapsed ? 'Expand navigation rail' : 'Collapse navigation rail'}
              className="hidden h-7 w-7 items-center justify-center rounded-lg border border-[#202020] bg-[#111111] text-[#898989] transition-colors hover:border-[#898989] hover:text-[#F2F2ED] lg:inline-flex"
            >
              {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            </button>
          )}
          {isMobile && (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              aria-label="Close navigation menu"
              className="rounded-lg p-1.5 text-[#898989] hover:bg-[#202020] hover:text-[#F2F2ED]"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {business && account.role !== 'customer' && (!collapsed || isMobile) && (
          <div className="mb-5 flex items-center gap-3 rounded-xl border border-[#202020] bg-[#111111] px-3 py-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#202020] bg-[#202020] text-[#F2F2ED]">
              <Store className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-[#F2F2ED]">{business.name}</p>
              <p className="truncate font-mono-num text-[11px] text-[#898989]">
                {business.location || business.business_type || business.currency}
              </p>
            </div>
          </div>
        )}

        <nav aria-label="Main navigation" className="grid gap-1">
          {navItems.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={() => setMobileOpen(false)}
              title={collapsed && !isMobile ? label : undefined}
              className={({ isActive }) =>
                `group relative flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
                  collapsed && !isMobile ? 'justify-center px-2' : ''
                } ${
                  isActive
                    ? 'bg-[#111111] text-[#F2F2ED] ring-1 ring-[#202020]'
                    : 'text-[#898989] hover:bg-[#111111]/60 hover:text-[#F2F2ED]'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <motion.span
                      layoutId="editorial-nav-indicator"
                      transition={{ type: 'spring', stiffness: 360, damping: 34 }}
                      aria-hidden="true"
                      className="absolute left-0 top-2 bottom-2 w-0.5 rounded-r-full bg-[#F2F2ED]"
                    />
                  )}
                  <Icon
                    className={`h-4 w-4 shrink-0 transition-colors ${
                      isActive ? 'text-[#F2F2ED]' : 'text-[#898989] group-hover:text-[#F2F2ED]'
                    }`}
                  />
                  {(!collapsed || isMobile) && <span className="truncate">{label}</span>}
                </>
              )}
            </NavLink>
          ))}
        </nav>
      </div>

      <div className="border-t border-[#202020] pt-3.5">
        <Link
          to="/profile"
          onClick={() => setMobileOpen(false)}
          title={collapsed && !isMobile ? `${account.name} (${roleLabel})` : undefined}
          className={`flex items-center gap-3 rounded-xl p-2 transition-colors hover:bg-[#111111] ${
            collapsed && !isMobile ? 'justify-center' : ''
          }`}
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#202020] bg-[#202020] text-xs font-semibold text-[#F2F2ED]">
            {initials}
          </span>
          {(!collapsed || isMobile) && (
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-[#F2F2ED]">{account.name}</p>
              <p className="truncate font-mono-num text-[11px] text-[#898989]">{roleLabel}</p>
            </div>
          )}
        </Link>
      </div>
    </div>
  )

  return (
    <div className="bg-obsidian-grid min-h-screen bg-transparent text-[#F2F2ED]">
      <a className="skip-link" href="#workspace-main">
        Skip to content
      </a>

      <div className="flex min-h-screen">
        {/* Desktop Editorial Navigation Rail */}
        <aside
          aria-label="Workspace navigation"
          className={`sticky top-3 m-3 hidden h-[calc(100vh-1.5rem)] shrink-0 rounded-2xl border border-[#202020] bg-[#050505]/88 backdrop-blur-xl transition-[width] duration-200 lg:block ${
            collapsed ? 'w-[76px]' : 'w-[244px]'
          }`}
        >
          {railContent(false)}
        </aside>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div className="fixed inset-0 bg-black/80 backdrop-blur-sm" onClick={() => setMobileOpen(false)} />
            <aside className="relative z-10 h-full w-72 border-r border-[#202020] bg-[#050505]">
              {railContent(true)}
            </aside>
          </div>
        )}

        {/* Main Viewport */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-[#202020] bg-[#000000]/75 px-4 backdrop-blur-xl sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Open navigation menu"
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#202020] bg-[#111111] text-[#F2F2ED] lg:hidden"
              >
                <Menu className="h-4 w-4" />
              </button>

              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  {business?.name && (
                    <span className="hidden truncate font-mono-num text-[11px] uppercase tracking-[0.16em] text-[#898989] xl:inline">
                      {business.name} /
                    </span>
                  )}
                  <span className="truncate font-display text-sm font-semibold text-[#F2F2ED] sm:text-base">
                    {pageContext.title}
                  </span>
                </div>
                <nav aria-label="Breadcrumbs" className="hidden items-center gap-1.5 text-[11px] text-[#898989] sm:flex">
                  {pageContext.crumbs.map((crumb, index) => (
                    <span key={`${crumb}-${index}`} className="flex items-center gap-1.5 truncate">
                      {index > 0 && <span className="text-[#202020]">/</span>}
                      <span>{crumb}</span>
                    </span>
                  ))}
                </nav>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              {/* Quick Search */}
              <form onSubmit={handleQuickSearch} className="relative hidden md:block">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#898989]" />
                <input
                  type="search"
                  value={quickQuery}
                  onChange={(e) => setQuickQuery(e.target.value)}
                  placeholder={account.role === 'customer' ? 'Find nearby shops…' : 'Jump to enquiries…'}
                  aria-label="Quick workspace search"
                  className="h-9 w-48 rounded-xl border border-[#202020] bg-[#111111] pl-8 pr-3 text-xs text-[#F2F2ED] placeholder:text-[#898989]/75 transition-all focus:w-64 focus:border-[#898989] focus:outline-none"
                />
              </form>

              <span className="hidden font-mono-num text-[11px] text-[#898989] xl:inline">{todayFormatted}</span>
              {business?.is_demo && <Badge tone="neutral">Demo Workspace</Badge>}

              {/* Notifications */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setNotifOpen((prev) => !prev)
                    setProfileMenuOpen(false)
                  }}
                  aria-label="Notifications"
                  className="relative inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#202020] bg-[#111111] text-[#898989] transition-colors hover:border-[#898989] hover:text-[#F2F2ED]"
                >
                  <Bell className="h-4 w-4" />
                  {alertsCount > 0 && (
                    <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#F2F2ED]" />
                  )}
                </button>
                {notifOpen && (
                  <div className="surface-elevated absolute right-0 mt-2 w-72 rounded-2xl p-4">
                    <div className="flex items-center justify-between border-b border-[#202020] pb-2.5">
                      <p className="font-mono-num text-[11px] font-semibold uppercase tracking-wider text-[#F2F2ED]">
                        Notifications
                      </p>
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        className="text-xs text-[#898989] hover:text-[#F2F2ED]"
                      >
                        Close
                      </button>
                    </div>
                    <p className="mt-3 text-xs leading-relaxed text-[#F2F2ED]">
                      {alertsCount > 0
                        ? `You have ${alertsCount} pending operational item${alertsCount === 1 ? '' : 's'} across inventory alerts, quotation approvals, and follow-ups.`
                        : 'All systems nominal. No urgent alerts at this moment.'}
                    </p>
                    {alertsCount > 0 && account.role !== 'customer' && (
                      <div className="mt-3 flex gap-2 border-t border-[#202020] pt-2.5 text-xs">
                        <Link
                          to="/inventory?low=true"
                          onClick={() => setNotifOpen(false)}
                          className="text-[#F2F2ED] underline decoration-[#898989] underline-offset-4"
                        >
                          Stock alerts
                        </Link>
                        <span className="text-[#202020]">·</span>
                        <Link
                          to="/quotations?status=PENDING_APPROVAL"
                          onClick={() => setNotifOpen(false)}
                          className="text-[#F2F2ED] underline decoration-[#898989] underline-offset-4"
                        >
                          Pending quotes
                        </Link>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* User Profile */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen((prev) => !prev)
                    setNotifOpen(false)
                  }}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#202020] bg-[#111111] px-2.5 py-1.5 text-xs font-medium text-[#F2F2ED] transition-colors hover:border-[#898989]"
                >
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#F2F2ED] text-[11px] font-semibold text-[#000000]">
                    {initials}
                  </span>
                  <span className="hidden max-w-[120px] truncate sm:inline">{account.name}</span>
                </button>

                {profileMenuOpen && (
                  <div className="surface-elevated absolute right-0 mt-2 w-56 rounded-2xl p-2">
                    <div className="border-b border-[#202020] px-3 py-2">
                      <p className="truncate text-xs font-semibold text-[#F2F2ED]">{account.name}</p>
                      <p className="truncate text-[11px] text-[#898989]">{account.email ?? roleLabel}</p>
                    </div>
                    <Link
                      to="/profile"
                      onClick={() => setProfileMenuOpen(false)}
                      className="mt-1 flex items-center gap-2 rounded-xl px-3 py-2 text-xs text-[#F2F2ED] hover:bg-[#202020]"
                    >
                      <UserCircle2 className="h-4 w-4 text-[#898989]" />
                      Profile & Account
                    </Link>
                    {account.role === 'owner' && (
                      <Link
                        to="/settings"
                        onClick={() => setProfileMenuOpen(false)}
                        className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs text-[#F2F2ED] hover:bg-[#202020]"
                      >
                        <Settings2 className="h-4 w-4 text-[#898989]" />
                        Business Settings
                      </Link>
                    )}
                    <button
                      type="button"
                      disabled={signingOut}
                      onClick={() => void handleLogout()}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs text-[#F2F2ED] hover:bg-[#202020]"
                    >
                      <LogOut className="h-4 w-4 text-[#898989]" />
                      {signingOut ? 'Signing out…' : 'Sign out'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </header>

          <main id="workspace-main" className="mx-auto w-full max-w-[1520px] flex-1 px-4 py-7 sm:px-6 lg:px-8">
            {children}
          </main>
        </div>
      </div>
    </div>
  )
}
