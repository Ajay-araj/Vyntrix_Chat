import { useState } from 'react'
import type { FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowRight,
  Check,
  ClipboardList,
  MessageSquare,
  Plus,
  RotateCcw,
  Search,
  Send,
  X,
} from 'lucide-react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ApiError } from '../../api/client'
import type { Business, Enquiry, EnquiryItem, Product } from '../../api/client'
import { customersApi } from '../../api/customers.api'
import { enquiriesApi } from '../../api/enquiries.api'
import { productsApi } from '../../api/products.api'
import { useToast } from '../../hooks/useToast'
import { Badge, StatusPill } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card, CardBody, CardHeader } from '../../components/ui/Card'
import { Field, Input, Select, Textarea } from '../../components/ui/Input'
import { PageHeader } from '../../components/ui/PageHeader'
import { EmptyState, ErrorNotice, LoadingState } from '../../components/ui/States'
import { Tabs } from '../../components/ui/Tabs'
import { formatDate, formatLabel, formatLanguageName, formatPrice } from '../../lib/format'
import { ProductFormModal } from '../catalogue/CataloguePage'

export function EnquiriesPage({ business, owner }: { business?: Business; owner: boolean }) {
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { push } = useToast()

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [customerId, setCustomerId] = useState('')
  const [busy, setBusy] = useState(false)
  const [analysingId, setAnalysingId] = useState<number | null>(null)
  const [error, setError] = useState<unknown>()

  const newEnquiry = params.get('new') === '1'
  const analysisUnavailable = business?.analysis_provider === 'unavailable'

  const enquiriesQuery = useQuery({
    queryKey: ['enquiries'],
    queryFn: ({ signal }) => enquiriesApi.list(signal),
  })
  const detailQuery = useQuery({
    queryKey: ['enquiry', id],
    queryFn: ({ signal }) => enquiriesApi.get(id!, signal),
    enabled: Boolean(id) && !newEnquiry,
  })

  const catalogueQuery = useQuery({
    queryKey: ['products', 'active'],
    queryFn: ({ signal }) => productsApi.list({ active: true }, signal),
  })

  const customersQuery = useQuery({
    queryKey: ['customers', 'active'],
    queryFn: ({ signal }) => customersApi.list('', true, signal),
    enabled: newEnquiry,
  })

  const list = enquiriesQuery.data ?? []
  const searchTerm = search.trim().toLowerCase()
  const filtered = list.filter((item) => {
    const matchesSearch = `${item.customer.name} ${item.message} ${item.reference}`
      .toLowerCase()
      .includes(searchTerm)
    if (!matchesSearch) return false
    if (statusFilter === 'ALL') return true
    if (statusFilter === 'PENDING') return item.state === 'RECEIVED' || item.state === 'NEEDS_CLARIFICATION'
    if (statusFilter === 'COMPLETED') return Boolean(item.quotation) || item.state === 'COMPLETED'
    return item.state === statusFilter
  })

  const selected = id
    ? detailQuery.isError ? undefined : detailQuery.data ?? list.find((item) => item.id === Number(id))
    : filtered[0]
  const emptyInbox = Boolean(enquiriesQuery.data && !list.length)
  const detailNotFound = detailQuery.error instanceof ApiError && detailQuery.error.status === 404

  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['enquiries'] }),
      queryClient.invalidateQueries({ queryKey: ['enquiry'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
    ])
  }

  function openNewEnquiry() {
    setError(undefined)
    setCustomerId('')
    navigate('/enquiries?new=1')
  }

  function clearFilters() {
    setSearch('')
    setStatusFilter('ALL')
  }

  async function createEnquiry(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || analysingId !== null) return
    const data = new FormData(e.currentTarget)
    setBusy(true)
    setError(undefined)
    let created: Enquiry
    try {
      const payload = customerId
        ? { customer_id: Number(customerId), message: String(data.get('message')) }
        : {
            customer_name: String(data.get('customer_name')),
            contact: String(data.get('contact') || '') || null,
            message: String(data.get('message')),
          }
      created = await enquiriesApi.create(payload)
    } catch (err) {
      setError(err)
      return
    } finally {
      setBusy(false)
    }

    queryClient.setQueryData<Enquiry[]>(['enquiries'], (current) =>
      [created, ...(current ?? []).filter((entry) => entry.id !== created.id)],
    )
    queryClient.setQueryData(['enquiry', String(created.id)], created)
    clearFilters()
    if (!analysisUnavailable) setAnalysingId(created.id)
    navigate(`/enquiries/${created.id}`)
    push({ variant: 'success', title: 'Enquiry saved' })
    void queryClient.invalidateQueries({ queryKey: ['customers'] })

    try {
      if (!analysisUnavailable) {
        const result = await enquiriesApi.process(created.id)
        queryClient.setQueryData(['enquiry', String(created.id)], result)
      }
    } catch {
      push({ variant: 'warning', title: 'Enquiry saved, but analysis could not finish' })
    } finally {
      setAnalysingId(null)
      await refresh()
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Enquiries"
        description="Capture natural-language requests, verify matched catalogue items, and draft quotations."
        actions={
          <Button
            variant="primary"
            icon={<Plus className="h-4 w-4" />}
            disabled={busy || analysingId !== null || newEnquiry}
            onClick={openNewEnquiry}
          >
            New enquiry
          </Button>
        }
      />

      <Tabs
        value={statusFilter}
        onChange={setStatusFilter}
        options={[
          { value: 'ALL', label: 'All', badge: list.length },
          {
            value: 'PENDING',
            label: 'Pending',
            badge: list.filter((i) => i.state === 'RECEIVED' || i.state === 'NEEDS_CLARIFICATION').length,
          },
          { value: 'MATCHED', label: 'Matched', badge: list.filter((i) => i.state === 'MATCHED').length },
          { value: 'FAILED', label: 'Failed', badge: list.filter((i) => i.state === 'FAILED').length },
          {
            value: 'COMPLETED',
            label: 'Quoted',
            badge: list.filter((i) => Boolean(i.quotation) || i.state === 'COMPLETED').length,
          },
        ]}
      />

      <ErrorNotice error={enquiriesQuery.error ?? error} retry={enquiriesQuery.error ? () => enquiriesQuery.refetch() : undefined} />

      <div className="grid items-start gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-4">
          <CardHeader title="Enquiry Inbox" description={`${filtered.length} visible`} icon={<MessageSquare className="h-4 w-4" />} />
          <div className="border-b border-white/8 p-3.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#898989]" />
              <Input
                aria-label="Search enquiries"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search customer, item, or ref…"
                className="pl-9"
              />
            </div>
          </div>

          {enquiriesQuery.isLoading && !enquiriesQuery.data && <LoadingState text="Loading enquiries…" />}

          {enquiriesQuery.data && filtered.length === 0 ? (
            <EmptyState
              title={emptyInbox ? 'No enquiries yet' : 'No enquiries match these filters'}
              description={emptyInbox ? 'New customer requests will appear here.' : undefined}
              action={!emptyInbox && (
                <Button variant="ghost" size="sm" onClick={clearFilters}>Clear filters</Button>
              )}
            />
          ) : (
            <ul className="max-h-[68vh] divide-y divide-white/6 overflow-y-auto">
              {filtered.map((item) => {
                const isSelected = !newEnquiry && selected?.id === item.id
                return (
                  <li key={item.id}>
                    <Link
                      to={`/enquiries/${item.id}`}
                      className={`block border-l-2 px-4 py-3.5 transition-colors ${
                        isSelected
                          ? 'border-[#F2F2ED] bg-[#F2F2ED]/10'
                          : 'border-transparent hover:bg-white/[0.03]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-semibold text-[#F2F2ED]">{item.customer.name}</span>
                        <span className="text-[11px] text-[#898989]">{formatDate(item.created_at)}</span>
                      </div>
                      <p className="mt-1 line-clamp-1 text-xs text-[#898989]">{item.message}</p>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <StatusPill value={item.state} />
                        <span className="font-mono-num text-[11px] text-[#898989]">{item.reference}</span>
                      </div>
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
        </Card>

        <div className="lg:col-span-8">
          {newEnquiry ? (
            <Card>
              <CardHeader
                title="New Customer Enquiry"
                description="Capture the request in the customer's exact words for AI extraction."
                action={
                  <button
                    type="button"
                    aria-label="Close new enquiry form"
                    onClick={() => setParams({})}
                    className="rounded-lg p-1.5 text-[#898989] hover:bg-white/8 hover:text-[#F2F2ED]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                }
              />
              <CardBody>
                <form onSubmit={createEnquiry} className="grid gap-4">
                  {Boolean(customersQuery.data?.length) && (
                    <Field label="Existing customer" hint="Optional">
                      <Select value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                        <option value="">Enter a new customer</option>
                        {customersQuery.data?.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                            {c.phone || c.email ? ` · ${c.phone || c.email}` : ''}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  )}
                  {!customerId && (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field label="Customer name">
                        <Input name="customer_name" required maxLength={120} autoFocus />
                      </Field>
                      <Field label="Contact" hint="Optional">
                        <Input name="contact" maxLength={120} placeholder="Phone or email" />
                      </Field>
                    </div>
                  )}
                  <Field label="Customer message">
                    <Textarea
                      name="message"
                      required
                      minLength={2}
                      maxLength={2000}
                      rows={4}
                      placeholder="e.g. I need 20 bags of cement and 10 PVC pipes 15mm."
                    />
                  </Field>
                  {analysisUnavailable && (
                    <p className="text-xs text-[#898989]">
                      AI extraction is currently unavailable. Save the enquiry to match catalogue items manually.
                    </p>
                  )}
                  <div className="flex justify-end">
                    <Button type="submit" variant="primary" loading={busy} icon={<Send className="h-4 w-4" />}>
                      {analysisUnavailable ? 'Save enquiry' : 'Save & analyse'}
                    </Button>
                  </div>
                </form>
              </CardBody>
            </Card>
          ) : selected ? (
            <EnquiryDetail
              key={`${selected.id}:${selected.reviewed_message ?? ''}`}
              record={selected}
              products={catalogueQuery.data ?? []}
              catalogueError={catalogueQuery.error}
              catalogueLoading={catalogueQuery.isPending}
              onCatalogueRetry={() => void catalogueQuery.refetch()}
              currency={business?.currency}
              analysisInProgress={analysingId === selected.id}
              analysisUnavailable={analysisUnavailable}
              owner={owner}
              onUpdate={refresh}
            />
          ) : (id ? detailQuery.isPending : enquiriesQuery.isPending) ? (
            <Card><LoadingState text={id ? 'Loading enquiry…' : 'Loading enquiries…'} /></Card>
          ) : id && detailQuery.error && !detailNotFound ? (
            <Card><CardBody><ErrorNotice error={detailQuery.error} retry={() => detailQuery.refetch()} /></CardBody></Card>
          ) : (
            <Card>
              <EmptyState
                title={detailNotFound ? 'Enquiry not found' : emptyInbox ? 'Create your first enquiry' : 'Select an enquiry'}
                description={emptyInbox
                  ? 'Enter a customer request to review items and draft a quotation.'
                  : 'Choose an enquiry from the inbox or create a new customer request.'}
                action={emptyInbox && !detailNotFound && (
                  <Button variant="primary" size="sm" onClick={openNewEnquiry}>New enquiry</Button>
                )}
              />
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}

function EnquiryDetail({
  record,
  products,
  catalogueError,
  catalogueLoading,
  onCatalogueRetry,
  currency,
  analysisInProgress,
  analysisUnavailable,
  owner,
  onUpdate,
}: {
  record: Enquiry
  products: Product[]
  catalogueError?: unknown
  catalogueLoading: boolean
  onCatalogueRetry: () => void
  currency?: string
  analysisInProgress: boolean
  analysisUnavailable: boolean
  owner: boolean
  onUpdate: () => Promise<void>
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { push } = useToast()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()
  const [editingMessage, setEditingMessage] = useState(false)
  const [addingManual, setAddingManual] = useState(false)
  const [addingProduct, setAddingProduct] = useState(false)
  const [messageText, setMessageText] = useState(record.reviewed_message ?? record.message)

  async function runAction(action: 'process' | 'quotation', revisedMessage?: string) {
    if (busy || analysisInProgress || (action === 'process' && analysisUnavailable)) return
    setBusy(true)
    setError(undefined)
    try {
      if (action === 'quotation') {
        const quote = await enquiriesApi.draftQuotation(record.id)
        await onUpdate()
        navigate(`/quotations/${quote.id}`)
      } else {
        const analysed = await enquiriesApi.process(record.id, revisedMessage)
        setEditingMessage(false)
        await onUpdate()
        if (!analysed.processing_error) push({ variant: 'success', title: 'Enquiry analysed' })
      }
    } catch (err) {
      setError(err)
      await onUpdate()
    } finally {
      setBusy(false)
    }
  }

  const sourceLabel = record.analysis_source
    ? { gemini: 'Gemini', groq: 'Groq', mock: 'Development mock', openai: 'OpenAI', ollama: 'Ollama' }[record.analysis_source]
    : null
  const catalogueEmpty = !catalogueLoading && !catalogueError && products.length === 0

  return (
    <Card>
      <CardHeader
        title={record.customer.name}
        description={`${record.reference} · ${formatDate(record.created_at)}${record.customer.contact ? ` · ${record.customer.contact}` : ''}`}
        action={<StatusPill value={record.state} />}
      />
      <CardBody className="space-y-5">
        {analysisInProgress && <p role="status" className="text-sm text-[#898989]">Enquiry saved. Analysing the request…</p>}
        {analysisUnavailable && !record.quotation && !analysisInProgress && (
          <p className="text-sm text-[#898989]">AI analysis is unavailable. You can still add catalogue items manually.</p>
        )}
        {/* Timeline Messages */}
        <div className="space-y-3">
          <div className="rounded-2xl border border-white/8 bg-[#000000] p-4">
            <div className="flex items-center justify-between text-xs text-[#898989]">
              <span className="font-semibold text-[#F2F2ED]">Customer Message</span>
              <Badge tone="neutral">{formatLanguageName(record.language)}</Badge>
            </div>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-[#F2F2ED]">{record.message}</p>
          </div>

          {record.reviewed_message && (
            <div className="rounded-2xl border border-[#F2F2ED]/25 bg-[#F2F2ED]/8 p-4">
              <p className="text-xs font-semibold text-[#F2F2ED]">Reviewed Message</p>
              <p className="mt-1.5 whitespace-pre-wrap text-sm text-[#F2F2ED]">{record.reviewed_message}</p>
            </div>
          )}

          {record.analysis_summary && (
            <div className="rounded-2xl border border-white/8 bg-[#111111] p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#F2F2ED]">Catalogue Review Summary</p>
                {sourceLabel && <Badge tone="accent">{sourceLabel}</Badge>}
              </div>
              <p className="mt-1.5 text-sm text-[#F2F2ED]">{record.analysis_summary}</p>
            </div>
          )}
        </div>

        <ErrorNotice error={error} />
        <ErrorNotice error={catalogueError} retry={onCatalogueRetry} />
        {record.processing_error && <ErrorNotice error={record.processing_error} />}

        {!record.quotation && catalogueEmpty && !addingManual && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 p-3 text-sm">
            <p className="text-[#898989]">
              {owner ? 'Add an active catalogue product to match requested items.' : 'Ask a workspace owner to add or activate the catalogue product.'}
            </p>
            {owner && (
              <Button variant="secondary" size="sm" onClick={() => setAddingProduct(true)}>
                Add catalogue product
              </Button>
            )}
          </div>
        )}

        {/* Extracted & Matched Items */}
        {record.items.length > 0 && (
          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#898989]">
              Requested Product Items ({record.items.length})
            </h3>
            <div className="space-y-3">
              {record.items.map((item) => (
                <EnquiryItemRow
                  key={`${item.id}:${item.method}:${item.quantity}`}
                  item={item}
                  enquiryId={record.id}
                  products={products}
                  locked={Boolean(record.quotation) || analysisInProgress}
                  currency={currency}
                  owner={owner}
                  onUpdate={onUpdate}
                />
              ))}
            </div>
          </div>
        )}

        {addingManual && products.length > 0 && (
          <ManualItemCard
            enquiryId={record.id}
            products={products}
            onSaved={async () => {
              setAddingManual(false)
              await onUpdate()
            }}
            onCancel={() => setAddingManual(false)}
          />
        )}

        {addingManual && products.length === 0 && (
          <div className="space-y-3 rounded-xl border border-white/10 p-3">
            <p role="status" className="text-sm text-[#898989]">
              {catalogueLoading
                ? 'Loading active catalogue products…'
                : catalogueError
                  ? 'Retry loading the catalogue to choose a product.'
                  : owner
                    ? 'Add an active catalogue product before saving an enquiry item.'
                    : 'Ask a workspace owner to add or activate the catalogue product.'}
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setAddingManual(false)}>Cancel</Button>
              {owner && catalogueEmpty && (
                <Button variant="secondary" size="sm" onClick={() => setAddingProduct(true)}>
                  Add catalogue product
                </Button>
              )}
            </div>
          </div>
        )}

        {editingMessage && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void runAction('process', messageText)
            }}
            className="space-y-3 rounded-2xl border border-white/10 bg-[#000000] p-4"
          >
            <Field label="Revise message and re-analyse">
              <Textarea
                required
                minLength={2}
                maxLength={2000}
                rows={3}
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
              />
            </Field>
            <div className="flex justify-end gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setEditingMessage(false)
                  setMessageText(record.reviewed_message ?? record.message)
                }}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={busy}>
                Analyse revised text
              </Button>
            </div>
          </form>
        )}

        {/* Action Bar */}
        <div className="flex flex-wrap items-center gap-2.5 border-t border-white/8 pt-4">
          {record.quotation ? (
            <Link to={`/quotations/${record.quotation.id}`}>
              <Button variant="primary" icon={<ClipboardList className="h-4 w-4" />}>
                Review {record.quotation.number} <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
          ) : (
            <>
              {record.state === 'MATCHED' && (
                <Button
                  variant="primary"
                  loading={busy}
                  disabled={analysisInProgress}
                  icon={<ClipboardList className="h-4 w-4" />}
                  onClick={() => void runAction('quotation')}
                >
                  Draft quotation
                </Button>
              )}
              {!analysisUnavailable && (record.state === 'RECEIVED' || record.state === 'FAILED') && (
                <Button
                  variant="secondary"
                  loading={busy}
                  disabled={analysisInProgress}
                  icon={<RotateCcw className="h-4 w-4" />}
                  onClick={() => void runAction('process')}
                >
                  {record.state === 'FAILED' ? 'Retry analysis' : 'Analyse enquiry'}
                </Button>
              )}
              {!addingManual && (
                <Button
                  variant="outline"
                  disabled={busy || analysisInProgress}
                  icon={<Plus className="h-4 w-4" />}
                  onClick={() => setAddingManual(true)}
                >
                  Add item manually
                </Button>
              )}
              {!editingMessage && !analysisUnavailable && (
                <Button variant="ghost" disabled={busy || analysisInProgress} onClick={() => setEditingMessage(true)}>
                  Edit & re-analyse
                </Button>
              )}
            </>
          )}
        </div>
      </CardBody>
      {owner && addingProduct && (
        <ProductFormModal
          open={addingProduct}
          currency={currency}
          onClose={() => setAddingProduct(false)}
          onSaved={async (product) => {
            setAddingProduct(false)
            await queryClient.invalidateQueries({ queryKey: ['products'] })
            push({
              variant: 'success',
              title: product.active ? 'Catalogue product added' : 'Product saved as inactive',
            })
          }}
        />
      )}
    </Card>
  )
}

function ManualItemCard({
  enquiryId,
  products,
  onSaved,
  onCancel,
}: {
  enquiryId: number
  products: Product[]
  onSaved: () => Promise<void>
  onCancel: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    setBusy(true)
    setError(undefined)
    try {
      await enquiriesApi.addManualItem(enquiryId, {
        product_id: Number(data.get('product')),
        quantity: Number(data.get('quantity')),
      })
      await onSaved()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3 rounded-2xl border border-white/10 bg-[#000000] p-4">
      <div className="grid gap-3 sm:grid-cols-12">
        <div className="sm:col-span-8">
          <Field label="Manual catalogue product">
            <Select name="product" required>
              <option value="">Choose a product</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} · {p.sku}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <div className="sm:col-span-4">
          <Field label="Quantity">
            <Input name="quantity" type="number" min={1} max={100000} step={1} required />
          </Field>
        </div>
      </div>
      <ErrorNotice error={error} />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" size="sm" loading={busy}>
          Save item
        </Button>
      </div>
    </form>
  )
}

function EnquiryItemRow({
  item,
  enquiryId,
  products,
  locked,
  currency,
  owner,
  onUpdate,
}: {
  item: EnquiryItem
  enquiryId: number
  products: Product[]
  locked: boolean
  currency?: string
  owner: boolean
  onUpdate: () => Promise<void>
}) {
  const resolved = Boolean(item.product && item.quantity)
  const [editing, setEditing] = useState(!resolved && !locked)
  const [productId, setProductId] = useState(item.product?.id.toString() ?? '')
  const [quantity, setQuantity] = useState(item.quantity?.toString() ?? '')
  const [rememberAlias, setRememberAlias] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()
  const selectedProduct = products.find((product) => String(product.id) === productId)
  const requestedQuantity = Number(quantity)

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!selectedProduct || !Number.isInteger(requestedQuantity) || requestedQuantity < 1 || requestedQuantity > 100000) return
    setBusy(true)
    setError(undefined)
    try {
      await enquiriesApi.resolveItem(enquiryId, item.id, {
        product_id: selectedProduct.id,
        quantity: requestedQuantity,
        remember_alias: owner && rememberAlias,
      })
      setEditing(false)
      await onUpdate()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    setBusy(true)
    setError(undefined)
    try {
      await enquiriesApi.removeItem(enquiryId, item.id)
      await onUpdate()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <article className="space-y-3 rounded-2xl border border-white/10 bg-[#000000] p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-[#F2F2ED]">
            {item.quantity ? `${item.quantity} × ` : 'Quantity needed · '}
            {item.requested}
          </p>
          <p className="mt-0.5 text-xs text-[#898989]">{item.reason}</p>
        </div>
        {resolved && <StatusPill value="MATCHED" />}
      </div>

      {item.product && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/8 bg-[#111111] px-3.5 py-2.5 text-xs">
          <div>
            <p className="font-semibold text-[#F2F2ED]">{item.product.name}</p>
            <p className="text-[#898989]">
              {item.product.sku} · {formatPrice(item.product.unit_price, currency)} / {item.product.unit}
            </p>
          </div>
          <div className="text-right">
            <p className="font-mono-num font-semibold text-[#F2F2ED]">{item.product.available} available</p>
            <p className="text-[#898989]">
              {item.method === 'owner'
                ? 'Owner verified'
                : item.confidence
                  ? `${formatLabel(item.method ?? 'match')} · ${Math.round(Number(item.confidence) * 100)}%`
                  : ''}
            </p>
          </div>
        </div>
      )}

      {!locked && editing && (
        <form onSubmit={save} className="space-y-3 border-t border-white/6 pt-3">
          {item.candidates.length > 0 && (
            <div className="grid gap-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#898989]">Suggested matches</p>
              {item.candidates.filter((candidate) => products.some((row) => row.id === candidate.product_id)).slice(0, 5).map((cand) => (
                <button
                  key={cand.product_id}
                  type="button"
                  onClick={() => setProductId(String(cand.product_id))}
                  className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left text-xs transition-colors ${
                    productId === String(cand.product_id)
                      ? 'border-[#F2F2ED]/50 bg-[#F2F2ED]/12 text-[#F2F2ED]'
                      : 'border-white/8 bg-[#111111] text-[#F2F2ED] hover:border-white/20'
                  }`}
                >
                  <span>
                    <strong className="block">{cand.name}</strong>
                    <span className="text-[11px] text-[#898989]">{cand.reason}</span>
                  </span>
                  <span className="font-mono-num text-[#F2F2ED]">{Math.round(cand.confidence * 100)}%</span>
                </button>
              ))}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-12">
            <div className="sm:col-span-8">
              <Field label="Catalogue product">
                <Select value={selectedProduct ? productId : ''} required disabled={!products.length || busy} onChange={(e) => setProductId(e.target.value)}>
                  <option value="">Choose a product</option>
                  {products.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name} · {row.sku}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <div className="sm:col-span-4">
              <Field label="Quantity">
                <Input
                  type="number"
                  min={1}
                  max={100000}
                  step={1}
                  required
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                />
              </Field>
            </div>
          </div>

          {owner && (
            <label className="inline-flex items-center gap-2 text-xs text-[#F2F2ED]">
              <input
                type="checkbox"
                checked={rememberAlias}
                onChange={(e) => setRememberAlias(e.target.checked)}
                className="accent-[#F2F2ED]"
              />
              Remember customer phrasing as an alias
            </label>
          )}

          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" size="sm" loading={busy} disabled={!selectedProduct} icon={<Check className="h-3.5 w-3.5" />}>
              Confirm item
            </Button>
            {resolved && (
              <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            )}
          </div>
        </form>
      )}

      {!locked && !editing && (
        <div className="flex flex-wrap gap-4 text-xs">
          <button type="button" onClick={() => setEditing(true)} className="font-medium text-[#F2F2ED] hover:underline">
            Correct item
          </button>
          <button type="button" disabled={busy} onClick={() => void remove()} className="text-[#898989] hover:text-[#F2F2ED]">
            Remove item
          </button>
        </div>
      )}

      <ErrorNotice error={error} />
    </article>
  )
}
