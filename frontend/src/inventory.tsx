import { useState } from 'react'
import type { FormEvent } from 'react'
import { ArrowRight, Boxes, Plus, Search, SquarePen, X } from 'lucide-react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { label, mutate, price, timeLabel, useQuery } from './api'
import type { Product, StockEvent } from './api'
import { Empty, ErrorNotice, Loading, Page, Status } from './components'

export function Inventory({ currency, owner }: { currency?: string; owner: boolean }) {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const { id } = useParams()
  const [newProduct, setNewProduct] = useState(false)
  const lowOnly = params.get('low') === 'true'
  const filters = new URLSearchParams()
  if (search.trim()) filters.set('search', search.trim())
  if (category) filters.set('category', category)
  if (lowOnly) filters.set('low', 'true')
  const query = useQuery<Product[]>('/products?' + filters.toString())
  const categories = useQuery<string[]>('/products/categories')
  const detail = useQuery<Product>(id ? '/products/' + id : null)
  const visible = query.data ?? []
  const selected = detail.data
  return <Page title="Inventory" description="Browse your catalogue, update stock, and track reservations."
    actions={owner && <button className="button primary" onClick={() => setNewProduct(true)}><Plus size={18} /> Add product</button>}>
    <ErrorNotice error={query.error ?? detail.error ?? categories.error} retry={detail.error ? detail.reload : categories.error ? categories.reload : query.reload} />
    {newProduct ? <section className="panel inventory-focus">
      <header className="panel-head"><h2>Add catalogue product</h2><button className="icon-button" aria-label="Close form" onClick={() => setNewProduct(false)}><X size={19} /></button></header>
      <div className="padded"><ProductForm currency={currency} onCancel={() => setNewProduct(false)} onSaved={(product) => {
        navigate('/inventory/' + product.id); setNewProduct(false); query.reload(); categories.reload()
      }} /></div>
    </section> : selected ? <ProductDetail key={selected.id} product={selected} currency={currency} owner={owner} reload={() => { query.reload(); detail.reload(); categories.reload() }} />
      : detail.pending && id && <div className="panel"><Loading text="Loading product…" /></div>}
    <section className="panel">
      <header className="panel-head"><div><h2>Product catalogue</h2>{query.data && <p>{visible.length} matching {visible.length === 1 ? 'product' : 'products'}</p>}</div><Boxes size={20} /></header>
      <div className="toolbar">
        <label className="search-field"><Search size={17} /><input aria-label="Search inventory" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search names, SKUs or aliases" /></label>
        <select aria-label="Filter by category" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All categories</option>{categories.data?.map((item) => <option key={item}>{item}</option>)}</select>
        <label className="check-label"><input type="checkbox" checked={lowOnly} onChange={(e) => setParams(e.target.checked ? { low: 'true' } : {})} /> Low stock only</label>
      </div>
      {query.pending && !query.data && <Loading />}
      {visible.length > 0 ? <div className="table-scroll"><table className="data-table inventory-table"><thead>
        <tr><th>Product</th><th>Category</th><th>Unit rate</th><th>Available</th><th>Reserved</th><th>Stock status</th><th><span className="sr-only">Details</span></th></tr>
      </thead><tbody>
        {visible.map((row) => <tr key={row.id} className={selected?.id === row.id ? 'highlighted-row' : ''}>
          <td><Link to={'/inventory/' + row.id} className="table-link"><strong>{row.name}</strong></Link><small>{row.sku}</small></td>
          <td>{row.category}</td><td>{price(row.unit_price, currency)}</td><td>{row.available} {row.unit}</td><td>{row.reserved}</td>
          <td><Status value={!row.active ? 'INACTIVE' : row.available === 0 ? 'OUT_OF_STOCK' : row.available <= row.min_stock ? 'LOW_STOCK' : 'AVAILABLE'} /></td>
          <td><Link to={'/inventory/' + row.id} className="icon-button" aria-label={'View ' + row.name}><ArrowRight size={17} /></Link></td>
        </tr>)}
      </tbody></table></div> : query.data && <Empty>No products match these filters.</Empty>}
    </section>
  </Page>
}

function ProductDetail({ product, reload, currency, owner }: { product: Product; reload: () => void; currency?: string; owner: boolean }) {
  const history = useQuery<StockEvent[]>('/products/' + product.id + '/stock-history')
  const [mode, setMode] = useState<'edit' | 'stock' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()
  async function adjust(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true)
    setError(undefined)
    try {
      await mutate('/products/' + product.id + '/stock', 'PATCH', { on_hand: Number(data.get('on_hand')), note: data.get('note') })
      setMode(null)
      reload()
      history.reload()
    } catch (failure) { setError(failure) }
    finally { setBusy(false) }
  }
  return <section className="panel inventory-focus">
    <header className="panel-head"><div><h2>{product.name}</h2><p>{product.sku} · {product.category}</p></div><Link className="icon-button" to="/inventory" aria-label="Close product details"><X size={19} /></Link></header>
    <div className="padded form-stack">
      <p>{product.description}</p>
      <dl className="stock-details">
        <div><dt>Available</dt><dd>{product.available}</dd></div><div><dt>Reserved</dt><dd>{product.reserved}</dd></div>
        <div><dt>On hand</dt><dd>{product.on_hand}</dd></div><div><dt>Reorder level</dt><dd>{product.min_stock}</dd></div>
      </dl>
      {product.aliases.length > 0 && <div className="alias-list"><strong>Aliases</strong>{product.aliases.map((alias) => <span key={alias.text} title={alias.source === 'owner' ? 'Owner correction' : 'Seeded alias'}>{alias.text}</span>)}</div>}
      {owner && <AliasEditor product={product} reload={reload} />}
      {mode === 'edit' ? <ProductForm product={product} currency={currency} onSaved={() => { setMode(null); reload() }} onCancel={() => setMode(null)} />
        : mode === 'stock' ? <form className="form-stack" onSubmit={adjust}>
          <div className="form-grid"><label>Physical stock on hand<input name="on_hand" type="number" min={product.reserved} max={1000000} step={1} required defaultValue={product.on_hand} /></label>
          <label>Reason<input name="note" minLength={2} maxLength={300} required placeholder="e.g. Stock received" /></label></div>
          <div className="actions"><button className="button primary" disabled={busy}>Save stock</button><button className="button subtle" type="button" disabled={busy} onClick={() => setMode(null)}>Cancel</button></div>
        </form> : owner && <div className="actions">
          <button className="button primary compact" onClick={() => setMode('stock')}>Adjust stock</button><button className="button subtle compact" onClick={() => setMode('edit')}><SquarePen size={16} /> Edit product</button>
        </div>}
      <ErrorNotice error={error ?? history.error} retry={history.error ? history.reload : undefined} />
      <details><summary>Stock history</summary>{history.pending && !history.data && <Loading />}
        {history.data?.length ? <ul className="stock-history">{history.data.map((event) =>
          <li key={event.id}><strong>{label(event.kind)} · {event.quantity_delta > 0 ? '+' : ''}{event.quantity_delta}</strong><small>{event.note} · {event.available_after} left · {timeLabel(event.created_at)}</small></li>)}</ul>
          : history.data && <Empty>No stock activity yet.</Empty>}</details>
    </div>
  </section>
}

function AliasEditor({ product, reload }: { product: Product; reload: () => void }) {
  const [wording, setWording] = useState('')
  const [error, setError] = useState<unknown>()
  const [busy, setBusy] = useState(false)
  const endpoint = '/products/' + product.id + '/aliases'

  async function change(aliasId?: number) {
    setBusy(true)
    setError(undefined)
    try {
      if (aliasId) await mutate(endpoint + '/' + aliasId, 'DELETE')
      else { await mutate(endpoint, 'POST', { text: wording }); setWording('') }
      reload()
    } catch (failure) { setError(failure) }
    finally { setBusy(false) }
  }

  return <details><summary>Manage aliases</summary>
    <ul className="stock-history">{product.aliases.map((alias) => <li className="record-head" key={alias.id}>
      <strong>{alias.text}</strong>
      <button className="text-link" type="button" disabled={busy} onClick={() => change(alias.id)} aria-label={'Remove alias ' + alias.text}>Remove</button>
    </li>)}</ul>
    <form className="form-stack" onSubmit={(event) => { event.preventDefault(); void change() }}>
      <label>New alias<input required maxLength={160} value={wording} onChange={(event) => setWording(event.target.value)} /></label>
      <ErrorNotice error={error} />
      <div className="actions"><button className="button primary compact" disabled={busy}>Add alias</button></div>
    </form>
  </details>
}

function ProductForm({ product, currency, onSaved, onCancel }: { product?: Product; currency?: string; onSaved: (product: Product) => void; onCancel: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = Object.fromEntries(new FormData(event.currentTarget))
    const payload = { ...data, cost_price: data.cost_price || null, min_stock: Number(data.min_stock), active: data.active === 'on',
      ...(!product ? { on_hand: Number(data.on_hand) } : {}) }
    setBusy(true)
    setError(undefined)
    try { onSaved(await mutate<Product>('' + (product ? '/products/' + product.id : '/products'), product ? 'PUT' : 'POST', payload)) }
    catch (failure) { setError(failure) }
    finally { setBusy(false) }
  }
  return <form className="form-stack" onSubmit={save}>
    <div className="form-grid product-fields">
      <label>Product name<input name="name" required maxLength={160} defaultValue={product?.name} /></label>
      <label>SKU<input name="sku" required maxLength={40} defaultValue={product?.sku} /></label>
      <label>Category<input name="category" required maxLength={60} defaultValue={product?.category} /></label>
      <label>Unit<input name="unit" required maxLength={24} defaultValue={product?.unit} placeholder="e.g. piece" /></label>
      <label>Unit rate{currency ? ' (' + currency + ')' : ''}<input name="unit_price" type="number" required min={0} max={99999999.99} step="0.01" defaultValue={product?.unit_price} /></label>
      <label>Cost price <span className="muted">(optional)</span><input name="cost_price" type="number" min={0} max={99999999.99} step="0.01" defaultValue={product?.cost_price ?? ''} /></label>
      <label>Tax %<input name="tax_percent" type="number" required min={0} max={100} step="0.01" defaultValue={product?.tax_percent} /></label>
      <label>Reorder level<input name="min_stock" type="number" required min={0} max={100000} step={1} defaultValue={product?.min_stock} /></label>
      {!product && <label>Opening stock<input name="on_hand" type="number" required min={0} max={1000000} step={1} /></label>}
    </div>
    <label>Description<textarea name="description" required maxLength={400} rows={2} defaultValue={product?.description} /></label>
    <label className="check-label"><input type="checkbox" name="active" defaultChecked={product?.active ?? true} /> Active in the catalogue</label>
    <ErrorNotice error={error} />
    <div className="actions"><button className="button primary" disabled={busy}>{product ? 'Save product' : 'Add product'}</button><button className="button subtle" type="button" disabled={busy} onClick={onCancel}>Cancel</button></div>
  </form>
}

