import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { ArrowUpRight, Bot, Boxes, ClipboardList, Clock3, LayoutDashboard, ListChecks, LogOut, MessageSquare, Settings2, Store, UsersRound } from 'lucide-react'
import { ApiError, api, mutate, useQuery } from './api'
import type { Account, Business } from './api'
import { Brand, Empty, ErrorNotice, Loading, Page } from './components'
import { AuthPage, Landing } from './auth'
import { Chatbot } from './chatbot'
import { Dashboard, Activity, FollowUps } from './overview'
import { Enquiries } from './enquiries'
import { Quotations } from './quotations'
import { Inventory } from './inventory'
import { Customers } from './customers'
import { Settings } from './settings'
import './style.css'

const nav = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/chat', label: 'Voice Chatbot', icon: Bot },
  { to: '/customers', label: 'Customers', icon: UsersRound },
  { to: '/enquiries', label: 'Enquiries', icon: MessageSquare },
  { to: '/quotations', label: 'Quotations', icon: ClipboardList },
  { to: '/inventory', label: 'Inventory', icon: Boxes },
  { to: '/follow-ups', label: 'Follow-ups', icon: Clock3 },
  { to: '/activity', label: 'Activity log', icon: ListChecks },
  { to: '/settings', label: 'Settings', icon: Settings2 },
]

function Workspace({ account, onLogout }: { account: Account; onLogout: () => Promise<void> }) {
  const business = useQuery<Business>('/business')
  const [error, setError] = useState<unknown>()
  const [busy, setBusy] = useState(false)
  const initials = account.name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase()
  const owner = account.role === 'owner'

  async function signOut() {
    setBusy(true)
    setError(undefined)
    try { await onLogout() }
    catch (failure) { setError(failure) }
    finally { setBusy(false) }
  }

  return <div className="app-shell">
    <a className="skip-link" href="#workspace-main">Skip to content</a>
    <aside className="sidebar" aria-label="Workspace sidebar">
      <Brand />
      {business.data && <div className="shop-switch"><span className="shop-icon"><Store size={18} /></span><div><strong>{business.data.name}</strong><small>{business.data.location || business.data.business_type}</small></div></div>}
      <nav aria-label="Main navigation">
        {nav.map(({ to, label, icon: Icon }) => <NavLink key={to} to={to} end={to === '/'}><Icon size={18} strokeWidth={1.8} />{label}</NavLink>)}
      </nav>
      <div className="sidebar-foot">
        <div className="avatar" aria-hidden="true">{initials}</div>
        <div><strong>{account.name}</strong><small>{owner ? 'Owner' : 'Staff'}</small></div>
      </div>
    </aside>
    <main id="workspace-main" className="workspace">
      <div className="topbar"><span>{business.data?.name ?? 'Workspace'}</span><div className="topbar-actions">
        {business.data?.is_demo && <span className="demo-badge">Fictional demo data</span>}
        <button className="button subtle compact" onClick={signOut} disabled={busy}><LogOut size={15} /> Sign out</button>
      </div></div>
      {Boolean(error) && <div className="workspace-notice"><ErrorNotice error={error} /></div>}
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/chat" element={<Chatbot business={business.data} />} />
        <Route path="/customers/:id?" element={<Customers owner={owner} />} />
        <Route path="/enquiries/:id?" element={<Enquiries business={business.data} owner={owner} />} />
        <Route path="/quotations/:id?" element={<Quotations business={business.data} owner={owner} />} />
        <Route path="/inventory/:id?" element={<Inventory currency={business.data?.currency} owner={owner} />} />
        <Route path="/follow-ups" element={<FollowUps />} />
        <Route path="/activity" element={<Activity />} />
        <Route path="/settings" element={<Settings business={business.data} error={business.error} reload={business.reload} owner={owner} />} />
        <Route path="/dashboard" element={<Navigate to="/" replace />} />
        <Route path="/login" element={<Navigate to="/" replace />} />
        <Route path="/register" element={<Navigate to="/" replace />} />
        <Route path="*" element={<Page title="Page not found" description="This workspace page could not be found."><Empty><Link to="/" className="text-link">Go to dashboard <ArrowUpRight size={15} /></Link></Empty></Page>} />
      </Routes>
    </main>
  </div>
}

function App() {
  const navigate = useNavigate()
  const [account, setAccount] = useState<Account | null>()
  const [error, setError] = useState<unknown>()
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    api<Account>('/auth/me', { signal: controller.signal })
      .then((session) => { if (!controller.signal.aborted) setAccount(session) })
      .catch((failure: unknown) => {
        if (controller.signal.aborted) return
        if (failure instanceof ApiError && failure.code === 'authentication_required') setAccount(null)
        else setError(failure)
      })
    return () => controller.abort()
  }, [reload])

  useEffect(() => {
    function expireSession() { setAccount(null); navigate('/login', { replace: true }) }
    window.addEventListener('vyntrix:session-expired', expireSession)
    return () => window.removeEventListener('vyntrix:session-expired', expireSession)
  }, [navigate])

  function signedIn(session: Account) {
    setAccount(session)
    navigate('/', { replace: true })
  }

  async function signOut() {
    await mutate<void>('/auth/logout', 'POST')
    setAccount(null)
    navigate('/login', { replace: true })
  }

  if (error) return <div className="workspace-notice"><ErrorNotice error={error}
    retry={() => { setError(undefined); setReload((count) => count + 1) }} /></div>
  if (account === undefined) return <Loading text="Checking your session…" />
  if (account) return <Workspace key={account.id} account={account} onLogout={signOut} />
  return <Routes>
    <Route path="/" element={<Landing onSuccess={signedIn} />} />
    <Route path="/login" element={<AuthPage key="login" register={false} onSuccess={signedIn} />} />
    <Route path="/register" element={<AuthPage key="register" register onSuccess={signedIn} />} />
    <Route path="*" element={<Navigate to="/login" replace />} />
  </Routes>
}

createRoot(document.getElementById('root')!).render(<StrictMode><BrowserRouter><App /></BrowserRouter></StrictMode>)

