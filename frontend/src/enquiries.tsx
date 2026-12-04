import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowRight, Check, ClipboardList, MessageSquare, Plus, RotateCcw, Search, Send, X } from 'lucide-react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { dateLabel, label, languageName, mutate, price, useQuery } from './api'
import type { Business, Customer, Enquiry, EnquiryItem, Product, Quote } from './api'
import { Empty, ErrorNotice, Loading, Page, Status } from './components'

export function Enquiries({ business, owner }: { business?: Business; owner: boolean }) {
  const query = useQuery<Enquiry[]>('/enquiries')
  const catalogue = useQuery<Product[]>('/products?active=true')
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [error, setError] = useState<unknown>()
  const [busy, setBusy] = useState(false)
  const [customerId, setCustomerId] = useState('')
  const list = query.data ?? []
  const selected = id ? list.find((item) => item.id === Number(id)) : list[0]
  const visible = list.filter((item) => (item.customer.name + ' ' + item.message).toLowerCase().includes(search.toLowerCase()))
  const newEnquiry = params.get('new') === '1'
  const customers = useQuery<Customer[]>(newEnquiry ? '/customers?active=true' : null)
  const analysisUnavailable = business?.analysis_provider === 'unavailable'

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setError(undefined)
    setBusy(true)
    let created: Enquiry | undefined
    try {
      const payload = customerId ? { customer_id: Number(customerId), message: data.get('message') } : Object.fromEntries(data)
      created = await mutate<Enquiry>('/enquiries', 'POST', payload)
      if (!analysisUnavailable) await mutate('/enquiries/' + created.id + '/process', 'POST')
    } catch (failure) {
      setError(failure)
    } finally {
      if (created) { navigate('/enquiries/' + created.id); query.reload() }
      setBusy(false)
    }
  }

  return <Page title="Enquiries" description="Capture a customer request, confirm the items, and draft a quotation."
    actions={<button className="button primary" onClick={() => { setError(undefined); setCustomerId(''); setParams({ new: '1' }) }}><Plus size={18} /> New enquiry</button>}>
    <ErrorNotice error={query.error ?? error} retry={query.error ? query.reload : undefined} />
    <div className="work-grid">
      <section className="panel record-list">
        <header className="panel-head"><div><h2>Inbox</h2><p>{list.length} {list.length === 1 ? 'enquiry' : 'enquiries'}</p></div><MessageSquare size={19} /></header>
        <label className="search-field"><Search size={17} /><input aria-label="Search enquiries" placeholder="Search enquiries" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
        {query.pending && !query.data && <Loading />}
        {visible.map((item) => <Link to={'/enquiries/' + item.id} className={'record-item ' + (!newEnquiry && selected?.id === item.id ? 'selected' : '')} key={item.id}>
          <div><strong>{item.customer.name}</strong><small>{dateLabel(item.created_at)}</small></div>
          <p>{item.message}</p><Status value={item.state} />
        </Link>)}
        {!visible.length && query.data && <Empty>No matching enquiries.</Empty>}
      </section>
      {newEnquiry ? <section className="panel">
        <header className="panel-head"><div><h2>New customer enquiry</h2><p>Enter the request exactly as the customer described it.</p></div><button className="icon-button" aria-label="Close form" onClick={() => setParams({})}><X size={19} /></button></header>
        <form className="form-stack padded" onSubmit={submit}>
          {Boolean(customers.data?.length) && <label>Customer<select aria-label="Customer for enquiry" value={customerId} onChange={(event) => setCustomerId(event.target.value)}>
            <option value="">Enter a new customer</option>{customers.data?.map((customer) => <option value={customer.id} key={customer.id}>{customer.name}{customer.phone || customer.email ? ' · ' + (customer.phone || customer.email) : ''}</option>)}
          </select></label>}
          <ErrorNotice error={customers.error} retry={customers.reload} />
          {!customerId && <div className="form-grid"><label>Customer name<input name="customer_name" required maxLength={120} autoFocus /></label>
          <label>Contact <span className="muted">(optional)</span><input name="contact" maxLength={120} placeholder="Phone or email" /></label></div>}
          <label>Customer message<textarea name="message" required minLength={2} maxLength={2000} rows={5} placeholder="Enter products, sizes, and quantities in the customer’s words." /></label>
          {analysisUnavailable && <p className="muted">The analysis service is unavailable. Save the enquiry to select products manually.</p>}
          <div className="actions"><button className="button primary" disabled={busy}><Send size={17} /> {busy ? 'Saving enquiry…' : analysisUnavailable ? 'Save enquiry' : 'Add and analyse'}</button></div>
        </form>
      </section> : selected ? <Conversation key={selected.id + ':' + selected.reviewed_message} record={selected}
        products={catalogue.data ?? []} catalogueError={catalogue.error} onUpdate={() => { setError(undefined); query.reload() }}
        currency={business?.currency} analysisUnavailable={analysisUnavailable} owner={owner} />
        : <section className="panel">{id && query.data ? <Empty>This enquiry could not be found.</Empty>
          : <Empty>Select an enquiry to review, or add a new customer request.</Empty>}</section>}
    </div>
  </Page>
}

function Conversation({ record, products, catalogueError, onUpdate, currency, analysisUnavailable, owner }: {
  record: Enquiry; products: Product[]; catalogueError?: Error; onUpdate: () => void; currency?: string; analysisUnavailable: boolean; owner: boolean
}) {
  const navigate = useNavigate()
  const [error, setError] = useState<unknown>()
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  const [manual, setManual] = useState(false)
  const [message, setMessage] = useState(record.reviewed_message ?? record.message)

  async function run(action: 'process' | 'quotation', replacement?: string) {
    setBusy(true)
    setError(undefined)
    try {
      if (action === 'quotation') {
        const quote = await mutate<Quote>('/enquiries/' + record.id + '/quotation', 'POST')
        navigate('/quotations/' + quote.id)
      } else {
        await mutate('/enquiries/' + record.id + '/process', 'POST', replacement ? { message: replacement } : undefined)
        setEditing(false)
      }
      onUpdate()
    } catch (failure) { setError(failure); onUpdate() }
    finally { setBusy(false) }
  }

  return <section className="panel conversation">
    <header className="panel-head"><div><h2>{record.customer.name}</h2><p>{record.reference} · {dateLabel(record.created_at)}{record.customer.contact ? ' · ' + record.customer.contact : ''}</p></div><Status value={record.state} /></header>
    <div className="conversation-body">
      <div className="chat-source"><span className="chat-icon"><MessageSquare size={17} /></span><div><strong>Customer message</strong><small>{languageName(record.language)}</small><p>{record.message}</p></div></div>
      {record.reviewed_message && <div className="chat-source"><span className="chat-icon"><Check size={17} /></span><div><strong>Reviewed message</strong><p>{record.reviewed_message}</p></div></div>}
      <ErrorNotice error={error ?? catalogueError} />
      {record.processing_error && <div className="notice error" role="alert"><p>{record.processing_error}</p></div>}
      {!record.processing_error && analysisUnavailable && !record.quotation && <p className="muted">Analysis service unavailable. You can add catalogue items manually.</p>}
      {record.analysis_summary && <div className="chat-source"><span className="chat-icon"><Check size={17} /></span><div><strong>Catalogue review</strong><p>{record.analysis_summary}</p></div></div>}
      {record.items.length > 0 && <div className="match-section">
        <h3>Requested items {record.analysis_source && <span className="muted">· {{ mock: 'Development mock extraction', gemini: 'Gemini AI extraction', openai: 'OpenAI extraction', ollama: 'Ollama extraction' }[record.analysis_source]}</span>}</h3>
        {record.items.map((item) => <ItemMatch key={item.id + ':' + item.method + ':' + item.quantity}
          item={item} enquiryId={record.id} products={products} locked={Boolean(record.quotation)} onUpdate={onUpdate} currency={currency} owner={owner} />)}
      </div>}
      {manual && <ManualItemForm enquiryId={record.id} products={products} onSaved={() => { setManual(false); setError(undefined); onUpdate() }} onCancel={() => setManual(false)} />}
      {editing && <form className="form-stack" onSubmit={(event) => { event.preventDefault(); void run('process', message) }}>
        <label>Corrected customer message<textarea required minLength={2} maxLength={2000} rows={4} value={message} onChange={(e) => setMessage(e.target.value)} /></label>
        <div className="actions"><button className="button primary" disabled={busy}>Analyse revised message</button><button className="button subtle" type="button" onClick={() => { setEditing(false); setMessage(record.reviewed_message ?? record.message) }}>Cancel</button></div>
      </form>}
      <div className="actions">
        {record.quotation ? <Link className="button primary" to={'/quotations/' + record.quotation.id}><ClipboardList size={17} /> Review {record.quotation.number} <ArrowRight size={17} /></Link> : <>
          {record.state === 'MATCHED' && <button className="button primary" disabled={busy} onClick={() => run('quotation')}><ClipboardList size={17} /> Draft quotation</button>}
          {(record.state === 'RECEIVED' || record.state === 'FAILED') && <button className="button subtle" disabled={busy} onClick={() => run('process')}><RotateCcw size={16} /> {busy ? 'Analysing…' : record.state === 'FAILED' ? 'Retry analysis' : 'Analyse enquiry'}</button>}
          {!manual && <button className="button subtle" disabled={busy || !products.length} onClick={() => setManual(true)}><Plus size={16} /> Add item manually</button>}
          {!editing && <button className="button subtle" disabled={busy} onClick={() => setEditing(true)}>Edit and reanalyse</button>}
        </>}
      </div>
    </div>
  </section>
}

function ManualItemForm({ enquiryId, products, onSaved, onCancel }: {
  enquiryId: number; products: Product[]; onSaved: () => void; onCancel: () => void
}) {
  const [error, setError] = useState<unknown>()
  const [saving, setSaving] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    setSaving(true)
    setError(undefined)
    try {
      await mutate('/enquiries/' + enquiryId + '/items', 'POST',
        { product_id: Number(values.get('product')), quantity: Number(values.get('quantity')) })
      onSaved()
    } catch (failure) { setError(failure) }
    finally { setSaving(false) }
  }
  return <form className="match-item form-stack" onSubmit={submit}>
    <div className="form-grid match-fields"><label>Manual catalogue product<select name="product" required>
      <option value="">Choose a product</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name} · {product.sku}</option>)}
    </select></label><label>Quantity<input name="quantity" type="number" min={1} max={100000} step={1} required /></label></div>
    <ErrorNotice error={error} />
    <div className="actions"><button className="button primary compact" disabled={saving}>Save item</button><button className="button subtle compact" type="button" onClick={onCancel} disabled={saving}>Cancel</button></div>
  </form>
}

function ItemMatch({ item, enquiryId, products, locked, onUpdate, currency, owner }: {
  item: EnquiryItem; enquiryId: number; products: Product[]; locked: boolean; onUpdate: () => void; currency?: string; owner: boolean
}) {
  const resolved = Boolean(item.product && item.quantity)
  const [isEditing, setEditing] = useState(!resolved && !locked)
  const [product, setProduct] = useState(item.product?.id.toString() ?? '')
  const [quantity, setQuantity] = useState(item.quantity?.toString() ?? '')
  const [remember, setRemember] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(undefined)
    try {
      await mutate('/enquiries/' + enquiryId + '/items/' + item.id, 'PATCH',
        { product_id: Number(product), quantity: Number(quantity), remember_alias: owner && remember })
      setEditing(false)
      onUpdate()
    } catch (failure) { setError(failure) }
    finally { setBusy(false) }
  }

  async function remove() {
    setBusy(true)
    setError(undefined)
    try {
      await mutate('/enquiries/' + enquiryId + '/items/' + item.id, 'DELETE')
      onUpdate()
    } catch (failure) { setError(failure) }
    finally { setBusy(false) }
  }

  return <article className="match-item">
    <div className="record-head"><div><strong>{item.quantity ?? 'Quantity needed'}{item.quantity ? ' × ' : ' · '}{item.requested}</strong><p>{item.reason}</p></div>
      {resolved && <Status value="MATCHED" />}</div>
    {item.product && <div className="match-result">
      <div><strong>{item.product.name}</strong><small>{item.product.sku} · {price(item.product.unit_price, currency)} / {item.product.unit}</small></div>
      <div className="match-stock"><strong>{item.product.available} available</strong><small>{item.method === 'owner' ? 'Owner verified'
        : item.confidence ? label(item.method ?? 'match') + ' · ' + Math.round(Number(item.confidence) * 100) + '% match score' : ''}</small></div>
    </div>}
    {!locked && (isEditing ? <form className="form-stack" onSubmit={save}>
      {item.candidates.length > 0 && <div className="candidate-list">{item.candidates.slice(0, 5).map((candidate) =>
        <button type="button" key={candidate.product_id} aria-pressed={product === String(candidate.product_id)} onClick={() => setProduct(String(candidate.product_id))}>
          <span><strong>{candidate.name}</strong><small>{candidate.reason}</small></span><small>{Math.round(candidate.confidence * 100)}%</small>
        </button>)}</div>}
      <div className="form-grid match-fields"><label>Catalogue product<select value={product} required onChange={(e) => setProduct(e.target.value)}><option value="">Choose a product</option>{products.map((row) => <option key={row.id} value={row.id}>{row.name} · {row.sku}</option>)}</select></label>
      <label>Quantity<input type="number" min={1} max={100000} step={1} required value={quantity} onChange={(e) => setQuantity(e.target.value)} /></label></div>
      {owner && <label className="check-label"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Save corrected product wording as an alias</label>}
      <div className="actions"><button className="button primary compact" disabled={busy}><Check size={16} /> Confirm item</button>{resolved && <button type="button" className="button subtle compact" onClick={() => setEditing(false)}>Cancel</button>}</div>
    </form> : <button type="button" className="text-link" onClick={() => setEditing(true)}>Correct item <ArrowRight size={15} /></button>)}
    {!locked && <button type="button" className="text-link" disabled={busy} onClick={remove}>Remove item</button>}
    <ErrorNotice error={error} />
  </article>
}

