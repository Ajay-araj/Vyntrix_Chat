import { ArrowRight, ClipboardCheck, Layers3, LockKeyhole, Store } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { mutate, useQuery } from './api'
import type { Account } from './api'
import { Brand, ErrorNotice } from './components'

function localDemo(onSuccess: (account: Account) => void) {
  return mutate<Account>('/auth/demo', 'POST').then(onSuccess)
}

export function Landing({ onSuccess }: { onSuccess: (account: Account) => void }) {
  const options = useQuery<{ demo_available: boolean }>('/auth/options')
  const [error, setError] = useState<unknown>()
  const [busy, setBusy] = useState(false)

  async function openDemo() {
    setBusy(true)
    setError(undefined)
    try { await localDemo(onSuccess) }
    catch (failure) { setError(failure) }
    finally { setBusy(false) }
  }

  return <div className="public-shell">
    <header className="public-nav"><Brand /><Link className="button public-secondary" to="/login">Sign in</Link></header>
    <main className="landing-grid">
      <div className="landing-main">
        <h1>Your business operations, intelligently connected.</h1>
        <p>Organise customer requests, track catalogue stock, and issue owner-approved quotations from one business workspace.</p>
        <div className="actions">
          <Link className="button public-primary" to="/register">Create a workspace <ArrowRight size={18} /></Link>
          {options.data?.demo_available && <button className="button public-secondary" onClick={openDemo} disabled={busy}>
            {busy ? 'Opening demo…' : 'Explore the local demo'}
          </button>}
        </div>
        <ErrorNotice error={error} />
      </div>
      <section className="landing-workflow" aria-label="How the workspace works">
        <div><Store size={23} /><span><strong>Capture customer requests</strong><p>Find contacts and log each enquiry against your catalogue.</p></span></div>
        <div><Layers3 size={23} /><span><strong>Verify price and stock</strong><p>Review matched products, availability, and a server-calculated quotation.</p></span></div>
        <div><ClipboardCheck size={23} /><span><strong>Approve and follow up</strong><p>Reserve inventory after owner approval, then download the PDF and track the follow-up.</p></span></div>
      </section>
    </main>
  </div>
}

export function AuthPage({ register, onSuccess }: { register: boolean; onSuccess: (account: Account) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError(undefined)
    const values = Object.fromEntries(new FormData(event.currentTarget))
    try {
      const credentials = { email: values.email, password: values.password }
      const payload = register ? {
        ...credentials, name: values.name, currency: String(values.currency).trim().toUpperCase(),
        business: { name: values.businessName, business_type: values.businessType || null },
      } : credentials
      onSuccess(await mutate<Account>(register ? '/auth/register' : '/auth/login', 'POST', payload))
    } catch (failure) { setError(failure) }
    finally { setBusy(false) }
  }

  return <div className="public-shell">
    <header className="public-nav"><Brand /><Link className="button public-secondary" to={register ? '/login' : '/register'}>{register ? 'Sign in' : 'Create a workspace'}</Link></header>
    <main className="auth-wrap">
      <section className="auth-panel">
        <div className="auth-icon"><LockKeyhole size={22} /></div>
        <h1>{register ? 'Create your workspace' : 'Sign in'}</h1>
        <p>{register ? 'Set up a business workspace with a separate catalogue, customers, and stock.' : 'Open your business workspace.'}</p>
        <form onSubmit={submit} className="form-stack">
          {register && <label>Your full name<input required name="name" maxLength={120} autoComplete="name" /></label>}
          <label>Email<input required type="email" name="email" maxLength={254} autoComplete="email" /></label>
          <label>Password<input required type="password" name="password" minLength={register ? 12 : 1} maxLength={128} autoComplete={register ? 'new-password' : 'current-password'} /></label>
          {register && <>
            <label>Business name<input name="businessName" required maxLength={160} autoComplete="organization" /></label>
            <div className="form-grid">
              <label>Business type <span className="muted">(optional)</span><input name="businessType" maxLength={80} /></label>
              <label>Currency code<input name="currency" required pattern="[A-Za-z]{3}" maxLength={3} defaultValue="INR" /></label>
            </div>
          </>}
          <ErrorNotice error={error} />
          <button className="button public-primary" disabled={busy}>{busy ? 'Please wait…' : register ? 'Create workspace' : 'Sign in'} <ArrowRight size={17} /></button>
        </form>
      </section>
    </main>
  </div>
}

