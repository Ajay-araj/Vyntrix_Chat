import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowDownToLine, Check, ClipboardList, Plus, SquarePen, Trash2, X } from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { dateLabel, label, mutate, price, useQuery } from './api'
import type { Business, Product, Quote } from './api'
import { Empty, ErrorNotice, Loading, Page, Status } from './components'

export function Quotations({ business, owner }: { business?: Business; owner: boolean }) {
  const query = useQuery<Quote[]>('/quotations')
  const catalogue = useQuery<Product[]>('/products?active=true')
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const filter = params.get('status') ?? ''
  const records = query.data?.filter((record) => !filter || record.status === filter) ?? []
  const quote = id ? query.data?.find((record) => record.id === Number(id)) : records[0]
  return <Page title="Quotations" description="Review verified rates, check stock, and approve a quotation when it’s ready.">
    <ErrorNotice error={query.error} retry={query.reload} />
    <div className="work-grid quotes-grid">
      <section className="panel record-list">
        <header className="panel-head"><div><h2>Quotation register</h2><p>{records.length} {records.length === 1 ? 'quotation' : 'quotations'}</p></div><ClipboardList size={19} /></header>
        <label className="filter-field">Status<select value={filter} onChange={(e) => setParams(e.target.value ? { status: e.target.value } : {})}>
          <option value="">All statuses</option>{['PENDING_APPROVAL', 'APPROVED', 'REJECTED'].map((status) => <option key={status} value={status}>{label(status)}</option>)}
        </select></label>
        {query.pending && !query.data && <Loading />}
        {records.map((record) => <Link key={record.id} to={'/quotations/' + record.id + (filter ? '?status=' + filter : '')}
          className={'record-item ' + (quote?.id === record.id ? 'selected' : '')}>
          <div><strong>{record.number}</strong><small>{dateLabel(record.created_at)}</small></div>
          <p>{record.customer_name} · {price(record.total, record.currency)}</p><Status value={record.status} />
        </Link>)}
        {!records.length && query.data && <Empty>No quotations for this filter.</Empty>}
      </section>
      {quote ? <QuoteDetail quote={quote} products={catalogue.data ?? []} business={business} owner={owner} reload={query.reload}
        key={quote.id + ':' + quote.version + ':' + quote.status} />
        : <section className="panel"><Empty>{id && query.data ? 'This quotation could not be found.' : 'Select a quotation or draft one from an enquiry.'}</Empty></section>}
    </div>
  </Page>
}

function QuoteDetail({ quote, products, business, owner, reload }: {
  quote: Quote; products: Product[]; business?: Business; owner: boolean; reload: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [confirmation, setConfirmation] = useState<'approve' | 'reject' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()
  const idempotencyKey = useRef<string>(null)
  const endpoint = '/quotations/' + quote.id
  const approved = quote.status === 'APPROVED'

  async function decide() {
    if (!confirmation) return
    setError(undefined)
    setBusy(true)
    try {
      idempotencyKey.current ??= crypto.randomUUID()
      await mutate(endpoint + '/' + confirmation, 'POST', { version: quote.version },
        confirmation === 'approve' ? { 'Idempotency-Key': idempotencyKey.current } : undefined)
      setConfirmation(null)
      reload()
    } catch (failure) { setError(failure); reload() }
    finally { setBusy(false) }
  }

  async function download() {
    setError(undefined)
    setBusy(true)
    try {
      const response = await fetch('/api/v1' + endpoint + '/pdf')
      if (!response.ok) {
        const body = await response.json().catch(() => null)
        throw new Error(body?.error?.message ?? 'Could not download the quotation PDF.')
      }
      const link = document.createElement('a')
      link.href = URL.createObjectURL(await response.blob())
      link.download = quote.number + '-r' + quote.version + '.pdf'
      link.click()
      const href = link.href
      window.setTimeout(() => URL.revokeObjectURL(href), 1000)
      if (quote.pdf_status !== 'READY') reload()
    } catch (failure) { setError(failure) }
    finally { setBusy(false) }
  }

  return <section className="panel quote-detail">
    <header className="panel-head"><div><h2>{quote.number}</h2><p>Revision {quote.version} · Created {dateLabel(quote.created_at)} · Valid until {dateLabel(quote.valid_until)}</p></div><Status value={quote.status} /></header>
    <div className="quote-body">
      <div className="quote-customer"><div><small>Prepared for</small><strong>{quote.customer_name}</strong>{quote.customer_contact && <p>{quote.customer_contact}</p>}</div>
        <Link className="text-link" to={'/enquiries/' + quote.enquiry_id}>View enquiry</Link></div>
      {editing ? <QuoteEditor quote={quote} products={products} maximum={business ? Number(business.max_discount_percent) : undefined}
        onCancel={() => setEditing(false)} onSaved={() => { setEditing(false); reload() }} /> : <>
        <div className="table-scroll"><table className="data-table">
          <thead><tr><th>Product</th><th>Qty</th><th>Available</th><th>Unit rate</th><th>Tax</th><th>Line total</th></tr></thead>
          <tbody>{quote.items.map((line) => <tr key={line.product_id}>
            <td><strong>{line.name}</strong><small>{line.sku} · {line.unit}</small></td><td>{line.quantity}</td>
            <td><span className={!approved && line.available < line.quantity ? 'low-count' : ''}>{line.available}</span></td>
            <td>{price(line.unit_price, quote.currency)}</td><td>{Number(line.tax_percent)}%</td><td>{price(line.total, quote.currency)}</td>
          </tr>)}</tbody>
        </table></div>
        <dl className="quote-totals">
          <div><dt>Subtotal</dt><dd>{price(quote.subtotal, quote.currency)}</dd></div>
          <div><dt>Discount ({Number(quote.discount_percent)}%)</dt><dd>−{price(quote.discount, quote.currency)}</dd></div>
          <div><dt>Tax</dt><dd>{price(quote.tax, quote.currency)}</dd></div>
          <div className="grand-total"><dt>Grand total</dt><dd>{price(quote.total, quote.currency)}</dd></div>
        </dl>
        {approved && <div className="notice info"><Check size={20} /><div><strong>Approved and stock reserved</strong><p>A follow-up task was created for {quote.customer_name}.</p>
          {quote.pdf_status === 'FAILED' && <p>PDF generation failed. Downloading retries it.</p>}</div></div>}
        {confirmation ? <div className="notice confirmation"><div><strong>{confirmation === 'approve' ? 'Approve and reserve stock?' : 'Reject this quotation?'}</strong>
          <p>{confirmation === 'approve' ? 'The system will recheck every item and reserve stock for this revision.' : 'The review will be marked rejected and stock will stay available.'}</p>
          <div className="actions"><button className={'button ' + (confirmation === 'approve' ? 'primary' : 'danger')} disabled={busy} onClick={decide}>{busy ? 'Saving…' : confirmation === 'approve' ? 'Confirm approval' : 'Confirm rejection'}</button>
            <button className="button subtle" disabled={busy} onClick={() => setConfirmation(null)}>Cancel</button></div></div></div> :
          <div className="actions">
            {owner && quote.status === 'PENDING_APPROVAL' && <><button className="button primary" onClick={() => setConfirmation('approve')}><Check size={17} /> Approve quotation</button><button className="button subtle" onClick={() => setConfirmation('reject')}><X size={16} /> Reject</button></>}
            {approved && <button className="button primary" onClick={download} disabled={busy}><ArrowDownToLine size={17} /> Download PDF</button>}
            {(!approved || owner) && <button className="button subtle" disabled={busy} onClick={() => { setError(undefined); setEditing(true) }}><SquarePen size={16} /> {approved ? 'Revise quotation' : 'Edit quotation'}</button>}
            {approved && <Link className="text-link" to="/follow-ups">View follow-ups</Link>}
          </div>}
      </>}
      <ErrorNotice error={error} />
    </div>
  </section>
}

function QuoteEditor({ quote, products, maximum, onCancel, onSaved }: {
  quote: Quote; products: Product[]; maximum?: number; onCancel: () => void; onSaved: () => void
}) {
  const [lines, setLines] = useState(quote.items.map((line) => ({ id: line.product_id, name: line.name, quantity: String(line.quantity) })))
  const [add, setAdd] = useState('')
  const [discount, setDiscount] = useState(quote.discount_percent)
  const [error, setError] = useState<unknown>()
  const [busy, setBusy] = useState(false)
  async function save(event: FormEvent) {
    event.preventDefault()
    setError(undefined)
    setBusy(true)
    try {
      await mutate('/quotations/' + quote.id, 'PUT', { version: quote.version, discount_percent: discount,
        items: lines.map((line) => ({ product_id: line.id, quantity: Number(line.quantity) })) })
      onSaved()
    } catch (failure) { setError(failure) }
    finally { setBusy(false) }
  }
  function addProduct() {
    const product = products.find((item) => String(item.id) === add)
    if (product) setLines([...lines, { id: product.id, name: product.name, quantity: '1' }])
    setAdd('')
  }
  return <form className="form-stack quote-editor" onSubmit={save}>
    {quote.status === 'APPROVED' && <div className="notice confirmation">Saving this revision releases its reserved stock and requires fresh approval.</div>}
    <div className="edit-lines">{lines.map((line) => <div key={line.id}>
      <strong>{line.name}</strong>
      <input aria-label={'Quantity for ' + line.name} type="number" required min={1} max={100000} step={1}
        value={line.quantity} onChange={(e) => setLines(lines.map((other) => other.id === line.id ? { ...other, quantity: e.target.value } : other))} />
      <button className="icon-button" type="button" aria-label={'Remove ' + line.name} onClick={() => setLines(lines.filter((other) => other.id !== line.id))}><Trash2 size={17} /></button>
    </div>)}</div>
    <label>Add catalogue product<div className="linked-controls"><select value={add} onChange={(e) => setAdd(e.target.value)}>
      <option value="">Choose a product</option>{products.filter((product) => !lines.some((line) => line.id === product.id)).map((product) =>
        <option key={product.id} value={product.id}>{product.name} · {product.sku}</option>)}
    </select><button className="button subtle" type="button" onClick={addProduct} disabled={!add || lines.length >= 30}><Plus size={17} /> Add</button></div></label>
    <label className="discount-field">Discount % {maximum !== undefined && <span className="muted">(up to {maximum}%)</span>}<input type="number" required min={0} max={maximum} step="0.01" value={discount} onChange={(e) => setDiscount(e.target.value)} /></label>
    <ErrorNotice error={error} />
    <div className="actions"><button className="button primary" disabled={busy || !lines.length}>Save and recalculate</button><button type="button" className="button subtle" onClick={onCancel} disabled={busy}>Cancel</button></div>
  </form>
}

