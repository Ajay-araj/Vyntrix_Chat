import { Plus, Search, UsersRound } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { mutate, useQuery } from './api'
import type { Customer } from './api'
import { Empty, ErrorNotice, Loading, Page, Status } from './components'

export function Customers({ owner }: { owner: boolean }) {
  const [search, setSearch] = useState('')
  const [creating, setCreating] = useState(false)
  const { id } = useParams()
  const navigate = useNavigate()
  const list = useQuery<Customer[]>('/customers?' + new URLSearchParams({ search: search.trim() }))
  const detail = useQuery<Customer>(id ? '/customers/' + id : null)

  function open(customer: Customer) {
    setCreating(false)
    list.reload()
    detail.reload()
    navigate('/customers/' + customer.id)
  }

  return <Page title="Customers" description="Manage the contacts available to enquiries and follow-ups."
    actions={<button className="button primary" onClick={() => setCreating(true)}><Plus size={18} /> Add customer</button>}>
    <ErrorNotice error={list.error ?? detail.error} retry={detail.error ? detail.reload : list.reload} />
    <div className="work-grid">
      <section className="panel record-list">
        <header className="panel-head"><h2>Customer directory</h2><UsersRound size={19} /></header>
        <label className="search-field"><Search size={17} /><input value={search} maxLength={160} onChange={(event) => setSearch(event.target.value)} aria-label="Search customers" placeholder="Name, email, or phone" /></label>
        {list.pending && !list.data && <Loading />}
        {list.data?.length === 0 && <Empty>No customers match your search.</Empty>}
        {list.data?.map((customer) => <Link to={'/customers/' + customer.id} onClick={() => setCreating(false)}
          className={'record-item ' + (String(customer.id) === id && !creating ? 'selected' : '')} key={customer.id}>
          <strong>{customer.name}</strong><p>{customer.email || customer.phone || customer.contact || 'No contact details'}</p>
          {!customer.active && <Status value="INACTIVE" />}
        </Link>)}
      </section>
      {creating || detail.data ?
        <CustomerEditor key={creating ? 'new' : detail.data?.id} customer={creating ? undefined : detail.data} owner={owner} onSaved={open}
          onCancel={() => { setCreating(false); navigate('/customers') }} />
        : <section className="panel">{detail.pending ? <Loading /> : <Empty>Select a customer or add a new contact.</Empty>}</section>}
    </div>
  </Page>
}

function CustomerEditor({ customer, owner, onSaved, onCancel }: {
  customer?: Customer; owner: boolean; onSaved: (customer: Customer) => void; onCancel: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [error, setError] = useState<unknown>()
  const [notice, setNotice] = useState('')
  const endpoint = customer ? '/customers/' + customer.id : '/customers'

  async function write(method: string, data?: unknown) {
    setBusy(true)
    setError(undefined)
    setNotice('')
    try {
      const result = await mutate<Customer>(endpoint, method, data)
      onSaved(result)
      setConfirm(false)
      setNotice(method === 'DELETE' ? 'Customer deactivated.' : 'Customer saved.')
    } catch (failure) { setError(failure) }
    finally { setBusy(false) }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const { name, email, phone, address } = Object.fromEntries(new FormData(event.currentTarget))
    void write(customer ? 'PUT' : 'POST', { name, email: email || null, phone: phone || null, address: address || null })
  }

  return <section className="panel">
    <header className="panel-head"><h2>{customer?.name ?? 'Add a customer'}</h2>{customer && <Status value={customer.active ? 'ACTIVE' : 'INACTIVE'} />}</header>
    <form className="form-stack padded" onSubmit={submit}>
      <label>Customer name<input name="name" required maxLength={120} defaultValue={customer?.name} /></label>
      <div className="form-grid">
        <label>Email<input name="email" type="email" maxLength={254} defaultValue={customer?.email ?? ''} /></label>
        <label>Phone<input name="phone" type="tel" maxLength={40} defaultValue={customer?.phone ?? ''} /></label>
      </div>
      <label>Address<textarea name="address" rows={2} maxLength={320} defaultValue={customer?.address ?? ''} /></label>
      {customer?.contact && <p className="muted">Enquiry contact · {customer.contact}</p>}
      <ErrorNotice error={error} />
      {notice && <div className="notice info" role="status">{notice}</div>}
      {confirm && <div className="notice confirmation">Deactivate this customer? Existing enquiries and quotations will keep their records.</div>}
      <div className="actions">
        <button className="button primary" disabled={busy}>Save customer</button>
        {owner && customer?.active && <button type="button" className={'button ' + (confirm ? 'danger' : 'subtle')} disabled={busy}
          onClick={() => confirm ? void write('DELETE') : setConfirm(true)}>{confirm ? 'Confirm deactivation' : 'Deactivate'}</button>}
        <button type="button" className="button subtle" onClick={onCancel} disabled={busy}>Close</button>
      </div>
    </form>
  </section>
}

