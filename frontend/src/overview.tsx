import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowRight, ArrowUpRight, Boxes, ClipboardCheck, ClipboardList, Clock3, MessageSquare, Package, Plus, UsersRound } from 'lucide-react'
import { Link } from 'react-router-dom'
import { dateLabel, label, mutate, useQuery, api } from './api'
import type { AuditEvent, Customer, DashboardData, FollowUp } from './api'
import { AuditRows, Empty, ErrorNotice, Loading, Page, Status } from './components'

export function Dashboard() {
  const query = useQuery<DashboardData>('/dashboard')
  const data = query.data
  const metrics = data ? [
    { name: 'Products', value: data.total_products, to: '/inventory', icon: Package },
    { name: 'Customers', value: data.total_customers, to: '/customers', icon: UsersRound },
    { name: 'Enquiries', value: data.total_enquiries, to: '/enquiries', icon: MessageSquare },
    { name: 'Pending quotations', value: data.pending_quotations, to: '/quotations?status=PENDING_APPROVAL', icon: ClipboardList },
    { name: 'Approved quotations', value: data.approved_quotations, to: '/quotations?status=APPROVED', icon: ClipboardCheck },
    { name: 'Low-stock products', value: data.low_stock_products, to: '/inventory?low=true', icon: Boxes },
    { name: 'Pending follow-ups', value: data.pending_follow_ups, to: '/follow-ups?status=PENDING', icon: Clock3 },
  ] : []
  return <Page title="Dashboard" description="See which enquiries, quotations, and stock items need your attention."
    actions={<Link className="button primary" to="/enquiries?new=1"><Plus size={18} /> New enquiry</Link>}>
    <ErrorNotice error={query.error} retry={query.reload} />
    {query.pending && !data && <Loading />}
    {data && <>
      <div className="metrics">{metrics.map(({ name, value, to, icon: Icon }) =>
        <Link key={name} to={to} className="metric">
          <span className="metric-icon"><Icon size={18} /></span>
          <ArrowUpRight className="metric-arrow" size={15} />
          <strong>{value}</strong><span>{name}</span>
        </Link>)}</div>
      <div className="dashboard-grid">
        <section className="panel activity-panel">
          <header className="panel-head"><div><h2>Recent activity</h2><p>Latest updates across the shop.</p></div><Link to="/activity" className="text-link">View log <ArrowRight size={15} /></Link></header>
          <AuditRows events={data.recent_activity} />
        </section>
        <div className="vertical-stack">
          <section className="panel">
            <header className="panel-head"><div><h2>Stock watch</h2><p>At or below your reorder level.</p></div><Link to="/inventory?low=true" className="icon-button" aria-label="View low-stock inventory"><ArrowRight size={18} /></Link></header>
            {data.low_stock.length ? <ul className="stock-watch">{data.low_stock.map((item) =>
              <li key={item.id}><Link to={'/inventory/' + item.id}><div><strong>{item.name}</strong><small>{item.sku}</small></div><span className="low-count">{item.available} left</span></Link></li>)}</ul>
              : <Empty>All active products are above their reorder level.</Empty>}
          </section>
          <section className="panel time-panel">
            <div className="panel-head"><div><h2>Processing time</h2><p>{data.measured_workflows} measured approved {data.measured_workflows === 1 ? 'workflow' : 'workflows'}</p></div><Clock3 size={20} /></div>
            <dl>
              <div><dt>Measured extraction and matching</dt><dd>{data.measured_workflows ? (data.measured_processing_ms / 1000).toFixed(3) + ' s' : '—'}</dd></div>
              {data.estimated_savings_ms !== null && <div><dt>Estimated time saved</dt><dd>{data.measured_workflows ? (data.estimated_savings_ms / 60000).toFixed(1) + ' min' : '—'}</dd></div>}
            </dl>
            {data.demo_baseline_seconds !== null && <p className="fine-print">Estimate uses a {data.demo_baseline_seconds / 60}-minute demo baseline per enquiry. Owner review time is excluded.</p>}
          </section>
        </div>
      </div>
      <section className="panel status-panel">
        <header className="panel-head"><h2>Workflow status</h2></header>
        <div className="status-grid">
          <StatusSummary title="Enquiries" statuses={data.enquiry_statuses} />
          <StatusSummary title="Quotations" statuses={data.quotation_statuses} />
        </div>
      </section>
    </>}
  </Page>
}

function StatusSummary({ title, statuses }: { title: string; statuses: Record<string, number> }) {
  return <div><h3>{title}</h3>{Object.keys(statuses).length ?
    <div className="status-summary">{Object.entries(statuses).sort().map(([key, count]) =>
      <div key={key}><Status value={key} /><strong>{count}</strong></div>)}</div> : <p className="muted">No records yet.</p>}</div>
}

export function Activity() {
  const [action, setAction] = useState('')
  const query = useQuery<AuditEvent[]>('/audit?limit=200' + (action ? '&action=' + action : ''))
  const actions = useQuery<string[]>('/audit/actions')
  return <Page title="Activity log" description="Review what happened, who did it, and when.">
    <section className="panel">
      <header className="panel-head"><h2>Shop events</h2><label className="inline-label">Event type <select value={action} onChange={(e) => setAction(e.target.value)}><option value="">All events</option>{actions.data?.map((item) => <option key={item} value={item}>{label(item)}</option>)}</select></label></header>
      <ErrorNotice error={query.error ?? actions.error} retry={actions.error ? actions.reload : query.reload} />
      {query.pending && !query.data && <Loading />}
      {query.data && <AuditRows events={query.data} />}
    </section>
  </Page>
}

export function FollowUps() {
  const query = useQuery<FollowUp[]>('/follow-ups')
  const initial = new URLSearchParams(location.search).get('status') ?? ''
  const [filter, setFilter] = useState(initial)
  const [creating, setCreating] = useState(false)
  const records = query.data?.filter((item) => !filter || item.status === filter)
  return <Page title="Follow-ups" description="Track customer follow-ups and reminders for approved quotations."
    actions={<button className="button primary" onClick={() => setCreating((open) => !open)}><Plus size={18} /> New follow-up</button>}>
    <ErrorNotice error={query.error} retry={query.reload} />
    {creating && <FollowUpForm onSaved={() => { query.reload(); setFilter(''); setCreating(false) }} onClose={() => setCreating(false)} />}
    {query.pending && !records && <Loading />}
    <section className="panel">
      <header className="panel-head"><h2>Customer tasks</h2><label className="inline-label">Status <select value={filter} onChange={(e) => setFilter(e.target.value)}><option value="">All statuses</option>{['PENDING', 'COMPLETED', 'CANCELLED'].map((item) => <option key={item} value={item}>{label(item)}</option>)}</select></label></header>
      {records?.length ? <div className="follow-list">{records.map((item) =>
        <FollowUpRow key={item.id + item.status + item.notes} item={item} onSaved={query.reload} />)}</div>
        : records && <Empty>No follow-ups for this status.</Empty>}
    </section>
  </Page>
}

function FollowUpForm({ onSaved, onClose }: { onSaved: () => void; onClose: () => void }) {
  const customers = useQuery<Customer[]>('/customers?active=true')
  const [error, setError] = useState<unknown>()
  const [busy, setBusy] = useState(false)

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    setBusy(true)
    setError(undefined)
    try {
      await mutate('/follow-ups', 'POST', { ...fields, customer_id: Number(fields.customer_id) })
      onSaved()
    } catch (failure) { setError(failure) }
    finally { setBusy(false) }
  }

  return <section className="panel inventory-focus">
    <header className="panel-head"><h2>Add a follow-up</h2></header>
    <form className="padded form-stack" onSubmit={save}>
      {customers.data?.length === 0 && <p><Link className="text-link" to="/customers">Add a customer</Link> to create a follow-up.</p>}
      <label>Customer<select name="customer_id" required><option value="">Choose a customer</option>
        {customers.data?.map((person) => <option value={person.id} key={person.id}>{person.name}</option>)}</select></label>
      <div className="form-grid">
        <label>Follow-up title<input name="title" required maxLength={120} /></label>
        <label>Due date<input type="date" name="due_date" required /></label>
      </div>
      <label>Notes<input name="notes" maxLength={500} /></label>
      <ErrorNotice error={error ?? customers.error} />
      <div className="actions"><button className="button primary" disabled={busy || !customers.data?.length}>Create follow-up</button>
        <button className="button subtle" type="button" disabled={busy} onClick={onClose}>Cancel</button></div>
    </form>
  </section>
}

function FollowUpRow({ item, onSaved }: { item: FollowUp; onSaved: () => void }) {
  const [status, setStatus] = useState(item.status)
  const [notes, setNotes] = useState(item.notes)
  const [preview, setPreview] = useState('')
  const [error, setError] = useState<unknown>()
  const [busy, setBusy] = useState(false)
  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(undefined)
    try { await mutate('/follow-ups/' + item.id, 'PATCH', { status, notes }); onSaved() }
    catch (failure) { setError(failure) }
    finally { setBusy(false) }
  }
  async function showPreview() {
    setBusy(true)
    setError(undefined)
    try {
      if (preview) setPreview('')
      else setPreview((await api<{ message: string }>('/follow-ups/' + item.id + '/preview')).message)
    } catch (failure) { setError(failure) }
    finally { setBusy(false) }
  }
  return <article className="follow-row">
    <div className="record-head"><div><h3>{item.title} · {item.customer_name}</h3><small>
      {item.quotation_id && <><Link className="text-link" to={'/quotations/' + item.quotation_id}>{item.quote_number}</Link> · Revision {item.version} · </>}
      Due {dateLabel(item.due_date)}</small></div><Status value={item.status} /></div>
    <form onSubmit={save} className="form-stack">
      <div className="form-grid"><label>Status<select value={status} onChange={(e) => setStatus(e.target.value as FollowUp['status'])}>{['PENDING', 'COMPLETED', 'CANCELLED'].map((option) => <option key={option} value={option}>{label(option)}</option>)}</select></label>
      <label>Notes<input value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} /></label></div>
      <div className="actions"><button className="button primary compact" disabled={busy || (item.notes === notes && item.status === status)}>Save changes</button><button className="button subtle compact" type="button" onClick={showPreview} disabled={busy}>{preview ? 'Hide preview' : 'Preview simulated message'}</button></div>
    </form>
    {preview && <div className="notice info"><MessageSquare size={18} /><div><strong>Simulated WhatsApp / SMS message</strong><p>{preview}</p></div></div>}
    <ErrorNotice error={error} />
  </article>
}
