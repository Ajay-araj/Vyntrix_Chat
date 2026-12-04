import { useState } from 'react'
import type { FormEvent } from 'react'
import { Store, UsersRound } from 'lucide-react'
import { mutate, useQuery } from './api'
import type { Account, Business, EmbeddingStatus } from './api'
import { Empty, ErrorNotice, Loading, Page } from './components'

export function Settings({ business, error, reload, owner }: { business?: Business; error?: Error; reload: () => void; owner: boolean }) {
  return <Page title="Business settings" description="View workspace details and manage business policies.">
    <ErrorNotice error={error} retry={reload} />
    {!business && !error && <Loading />}
    {business && <div className="vertical-stack">
      <BusinessSettings business={business} owner={owner} reload={reload} />
      {owner && <CatalogueIndex />}
      {owner && !business.is_demo && <StaffSettings />}
    </div>}
  </Page>
}

function CatalogueIndex() {
  const index = useQuery<EmbeddingStatus>('/products/embeddings')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()
  const [notice, setNotice] = useState('')

  async function rebuild() {
    setBusy(true)
    setError(undefined)
    setNotice('')
    try {
      const result = await mutate<EmbeddingStatus>('/products/embeddings/rebuild', 'POST')
      setNotice(result.indexed + ' products indexed.')
      index.reload()
    } catch (failure) { setError(failure) }
    finally { setBusy(false) }
  }

  const state = index.data
  return <section className="panel settings-panel">
    <header className="panel-head"><div><h2>Catalogue retrieval</h2><p>Product names, aliases, and PostgreSQL text similarity are available for matching.</p></div></header>
    <ErrorNotice error={index.error} retry={index.reload} />
    {index.pending && !state && <Loading />}
    {state && <div className="padded form-stack">
      {state.model ? <p>{state.indexed} of {state.active_products} active products indexed by {state.model}. Semantic suggestions use {state.engine === 'pgvector' ? 'pgvector' : 'cosine similarity'}.</p>
        : <p>Configure Gemini or Ollama embeddings to enable semantic catalogue suggestions.</p>}
      <ErrorNotice error={error} />
      {notice && <div className="notice info" role="status">{notice}</div>}
      {state.model && <div className="actions"><button className="button subtle" onClick={rebuild} disabled={busy}>
        {busy ? 'Indexing catalogue…' : state.indexed > 0 && state.indexed < state.active_products ? 'Index next batch' : 'Rebuild catalogue index'}
      </button></div>}
    </div>}
  </section>
}

function BusinessSettings({ business, owner, reload }: { business: Business; owner: boolean; reload: () => void }) {
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState<unknown>()
  const providers = { gemini: 'Gemini AI', mock: 'Development mock', openai: 'OpenAI', ollama: 'Local Ollama model', unavailable: 'Unavailable' }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = Object.fromEntries(new FormData(event.currentTarget))
    setBusy(true)
    setError(undefined)
    setNotice('')
    try {
      await mutate<Business>('/business', 'PUT', {
        ...data, business_type: data.business_type || null, email: data.email || null,
        phone: data.phone || null, address: data.address || null,
        quote_validity_days: Number(data.quote_validity_days), follow_up_days: Number(data.follow_up_days),
      })
      setNotice('Business settings saved.')
      reload()
    } catch (failure) { setError(failure) }
    finally { setBusy(false) }
  }

  return <section className="panel settings-panel">
    <header className="panel-head"><div><h2><Store size={21} /> Business profile</h2><p>{business.name}</p></div>{business.is_demo && <span className="demo-badge">Fictional demo data</span>}</header>
    <dl><div><dt>Owner</dt><dd>{business.owner}</dd></div><div><dt>Quotation currency</dt><dd>{business.currency}</dd></div>
      <div><dt>Enquiry analysis</dt><dd>{providers[business.analysis_provider]}</dd></div>
      <div><dt>Voice &amp; language engine</dt><dd>{business.voice_provider === 'sarvam' ? 'Sarvam AI (STT & TTS)' : 'Unavailable'}</dd></div>
      <div><dt>Customer messages</dt><dd>Simulated previews</dd></div></dl>
    {owner ? <form className="padded form-stack" onSubmit={submit}>
      <div className="form-grid">
        <label>Business name<input name="name" required maxLength={160} defaultValue={business.name} /></label>
        <label>Business type<input name="business_type" maxLength={80} defaultValue={business.business_type ?? ''} /></label>
        <label>Location<input name="location" maxLength={160} defaultValue={business.location} /></label>
        <label>Business email<input name="email" type="email" maxLength={254} defaultValue={business.email ?? ''} /></label>
        <label>Phone<input name="phone" type="tel" maxLength={40} defaultValue={business.phone ?? ''} /></label>
        <label>Address<input name="address" maxLength={320} defaultValue={business.address ?? ''} /></label>
        <label>Maximum discount %<input name="max_discount_percent" type="number" min={0} max={100} step="0.01" required defaultValue={business.max_discount_percent} /></label>
        <label>Quotation validity (days)<input name="quote_validity_days" type="number" min={1} max={365} required defaultValue={business.quote_validity_days} /></label>
        <label>Follow-up interval (days)<input name="follow_up_days" type="number" min={1} max={365} required defaultValue={business.follow_up_days} /></label>
        <label>Preferred analysis language<input name="preferred_language" maxLength={24} required defaultValue={business.preferred_language} /></label>
      </div>
      <ErrorNotice error={error} />
      {notice && <div className="notice info" role="status">{notice}</div>}
      <div className="actions"><button className="button primary" disabled={busy}>Save business settings</button></div>
    </form> : <dl>
      <div><dt>Business type</dt><dd>{business.business_type || '—'}</dd></div>
      <div><dt>Location</dt><dd>{business.location || '—'}</dd></div>
      <div><dt>Quotation validity</dt><dd>{business.quote_validity_days} days</dd></div>
      <div><dt>Preferred analysis language</dt><dd>{business.preferred_language}</dd></div>
    </dl>}
  </section>
}

function StaffSettings() {
  const staff = useQuery<Account[]>('/business/staff')
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()
  const [notice, setNotice] = useState('')

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError(undefined)
    setNotice('')
    try {
      await mutate('/business/staff', 'POST', Object.fromEntries(new FormData(event.currentTarget)))
      staff.reload()
      setAdding(false)
      setNotice('Staff account created.')
    } catch (failure) { setError(failure) }
    finally { setBusy(false) }
  }

  return <section className="panel">
    <header className="panel-head"><h2><UsersRound size={21} /> Staff accounts</h2>
      {!adding && <button className="button subtle compact" onClick={() => setAdding(true)}>Add staff member</button>}</header>
    <ErrorNotice error={staff.error} retry={staff.reload} />
    {staff.pending && !staff.data && <Loading />}
    {staff.data?.length === 0 && !adding && <Empty>No staff accounts yet.</Empty>}
    {staff.data?.length ? <ul className="stock-watch">{staff.data.map((person) =>
      <li key={person.id} className="staff-row"><strong>{person.name}</strong><small>{person.email}</small></li>)}</ul> : null}
    {notice && <div className="notice info" role="status">{notice}</div>}
    {adding && <form className="form-stack padded" onSubmit={add}>
      <div className="form-grid">
        <label>Full name<input name="name" required maxLength={120} /></label>
        <label>Email<input name="email" type="email" required maxLength={254} /></label>
        <label>Initial password<input name="password" type="password" required minLength={12} maxLength={128} autoComplete="new-password" /></label>
      </div>
      <ErrorNotice error={error} />
      <div className="actions"><button className="button primary" disabled={busy}>Create staff account</button>
        <button type="button" className="button subtle" disabled={busy} onClick={() => setAdding(false)}>Cancel</button></div>
    </form>}
  </section>
}

