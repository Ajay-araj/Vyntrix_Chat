import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDownToLine, Check, ClipboardList, Plus, SquarePen, Trash2, X } from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ApiError } from '../../api/client'
import type { Business, Product, Quote } from '../../api/client'
import { productsApi } from '../../api/products.api'
import { quotationsApi } from '../../api/quotations.api'
import { useToast } from '../../hooks/useToast'
import { PaymentPanel } from '../../components/domain/PaymentPanel'
import { StatusPill } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card, CardBody, CardHeader } from '../../components/ui/Card'
import { Field, Input, Select } from '../../components/ui/Input'
import { ConfirmDialog } from '../../components/ui/Modal'
import { PageHeader } from '../../components/ui/PageHeader'
import { EmptyState, ErrorNotice, LoadingState } from '../../components/ui/States'
import { DataTable } from '../../components/ui/Table'
import { Tabs } from '../../components/ui/Tabs'
import { formatDate, formatPrice } from '../../lib/format'

export function QuotationsPage({ business, owner }: { business?: Business; owner: boolean }) {
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const queryClient = useQueryClient()
  const statusFilter = params.get('status') ?? ''

  const quotesQuery = useQuery({
    queryKey: ['quotations'],
    queryFn: ({ signal }) => quotationsApi.list(signal),
  })
  const detailQuery = useQuery({
    queryKey: ['quotation', id],
    queryFn: ({ signal }) => quotationsApi.get(id!, signal),
    enabled: Boolean(id),
  })

  const catalogueQuery = useQuery({
    queryKey: ['products', 'active'],
    queryFn: ({ signal }) => productsApi.list({ active: true }, signal),
  })

  const allQuotes = quotesQuery.data ?? []
  const records = allQuotes.filter((q) => !statusFilter || q.status === statusFilter)
  const selected = id
    ? detailQuery.isError ? undefined : detailQuery.data ?? allQuotes.find((q) => q.id === Number(id))
    : records[0]

  async function reload() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['quotations'] }),
      queryClient.invalidateQueries({ queryKey: ['quotation'] }),
      queryClient.invalidateQueries({ queryKey: ['enquiries'] }),
      queryClient.invalidateQueries({ queryKey: ['enquiry'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      queryClient.invalidateQueries({ queryKey: ['products'] }),
      queryClient.invalidateQueries({ queryKey: ['inventory-summary'] }),
      queryClient.invalidateQueries({ queryKey: ['follow-ups'] }),
      queryClient.invalidateQueries({ queryKey: ['follow-up'] }),
    ])
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Quotations"
        description="Inspect server-calculated subtotals and tax, revise quantities, approve stock reservations, and export PDFs."
      />

      <Tabs
        value={statusFilter || 'ALL'}
        onChange={(val) => setParams(val === 'ALL' ? {} : { status: val })}
        options={[
          { value: 'ALL', label: 'All', badge: allQuotes.length },
          {
            value: 'PENDING_APPROVAL',
            label: 'Pending Approval',
            badge: allQuotes.filter((q) => q.status === 'PENDING_APPROVAL').length,
          },
          { value: 'APPROVED', label: 'Approved', badge: allQuotes.filter((q) => q.status === 'APPROVED').length },
          { value: 'REJECTED', label: 'Rejected', badge: allQuotes.filter((q) => q.status === 'REJECTED').length },
        ]}
      />

      <ErrorNotice error={quotesQuery.error} retry={() => quotesQuery.refetch()} />
      {id && <ErrorNotice error={detailQuery.error} retry={() => detailQuery.refetch()} />}

      <div className="grid items-start gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-4">
          <CardHeader title="Quotation Register" description={`${records.length} quotations`} icon={<ClipboardList className="h-4 w-4" />} />
          {quotesQuery.isLoading && !quotesQuery.data && <LoadingState text="Loading quotations…" />}
          {quotesQuery.data && records.length === 0 ? (
            <EmptyState title="No quotations for this filter" />
          ) : (
            <ul className="max-h-[68vh] divide-y divide-white/6 overflow-y-auto">
              {records.map((record) => {
                const isSelected = selected?.id === record.id
                return (
                  <li key={record.id}>
                    <Link
                      to={`/quotations/${record.id}${statusFilter ? `?status=${statusFilter}` : ''}`}
                      className={`block border-l-2 px-4 py-3.5 transition-colors ${
                        isSelected
                          ? 'border-[#F2F2ED] bg-[#F2F2ED]/10'
                          : 'border-transparent hover:bg-white/[0.03]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono-num text-sm font-semibold text-[#F2F2ED]">{record.number}</span>
                        <span className="text-[11px] text-[#898989]">{formatDate(record.created_at)}</span>
                      </div>
                      <p className="mt-1 truncate text-xs text-[#898989]">
                        {record.customer_name} · <span className="font-mono-num text-[#F2F2ED]">{formatPrice(record.total, record.currency)}</span>
                      </p>
                      <div className="mt-2">
                        <StatusPill value={record.status} />
                      </div>
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
        </Card>

        <div className="lg:col-span-8">
          {selected ? (
            <QuoteDetailCard
              key={`${selected.id}:${selected.version}:${selected.status}`}
              quote={selected}
              products={catalogueQuery.data ?? []}
              business={business}
              owner={owner}
              onReload={reload}
            />
          ) : id && detailQuery.isPending ? (
            <Card><LoadingState text="Loading quotation…" /></Card>
          ) : (
            <Card>
              <EmptyState
                title={id && quotesQuery.data ? 'Quotation not found' : 'Select a quotation'}
                description="Choose a quotation from the register or draft one from a matched enquiry."
              />
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}

function QuoteDetailCard({
  quote,
  products,
  business,
  owner,
  onReload,
}: {
  quote: Quote
  products: Product[]
  business?: Business
  owner: boolean
  onReload: () => Promise<void>
}) {
  const { push } = useToast()
  const [editing, setEditing] = useState(false)
  const [confirmAction, setConfirmAction] = useState<'approve' | 'reject' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()
  const idempotencyKey = useRef<string | null>(null)
  const approved = quote.status === 'APPROVED'

  async function decide() {
    if (!confirmAction || busy) return
    setBusy(true)
    setError(undefined)
    try {
      if (confirmAction === 'approve') {
        idempotencyKey.current ??= Array.from(crypto.getRandomValues(new Uint8Array(16)),
          (part) => part.toString(16).padStart(2, '0')).join('')
        await quotationsApi.approve(quote.id, quote.version, idempotencyKey.current)
      } else {
        await quotationsApi.reject(quote.id, quote.version)
      }
      setConfirmAction(null)
      await onReload()
      push({
        variant: confirmAction === 'approve' ? 'success' : 'info',
        title: confirmAction === 'approve' ? 'Quotation approved & stock reserved' : 'Quotation rejected',
      })
    } catch (err) {
      setError(err)
      if (err instanceof ApiError && ['stale_version', 'quote_already_decided'].includes(err.code)) {
        push({ variant: 'warning', title: err.message })
        setConfirmAction(null)
        await onReload()
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader
        title={quote.number}
        description={`Revision ${quote.version} · Created ${formatDate(quote.created_at)} · Valid until ${formatDate(quote.valid_until)}`}
        action={<StatusPill value={quote.status} />}
      />
      <CardBody className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/8 bg-[#000000] px-4 py-3">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-[#898989]">Prepared for</p>
            <p className="text-sm font-semibold text-[#F2F2ED]">{quote.customer_name}</p>
            {quote.customer_contact && <p className="text-xs text-[#898989]">{quote.customer_contact}</p>}
          </div>
          <Link to={`/enquiries/${quote.enquiry_id}`} className="text-xs font-medium text-[#F2F2ED] hover:underline">
            View source enquiry →
          </Link>
        </div>

        {editing ? (
          <QuoteEditor
            quote={quote}
            products={products}
            maximum={business ? Number(business.max_discount_percent) : undefined}
            onCancel={() => setEditing(false)}
            onSaved={async () => {
              setEditing(false)
              await onReload()
              push({ variant: 'success', title: 'Quotation updated by server' })
            }}
          />
        ) : (
          <>
            <QuotePdfSection quote={quote} onReload={onReload} />

            <DataTable headers={['Product', 'Qty', 'Available', 'Unit rate', 'Tax %', 'Line total']}>
              {quote.items.map((line) => (
                <tr key={line.product_id}>
                  <td className="px-4 py-3 pl-5">
                    <p className="font-medium text-[#F2F2ED]">{line.name}</p>
                    <p className="text-xs text-[#898989]">
                      {line.sku} · {line.unit}
                    </p>
                  </td>
                  <td className="font-mono-num px-4 py-3 text-[#F2F2ED]">{line.quantity}</td>
                  <td className="font-mono-num px-4 py-3">
                    <span className={!approved && line.available < line.quantity ? 'font-semibold text-[#F2F2ED]' : 'text-[#898989]'}>
                      {line.available}
                    </span>
                  </td>
                  <td className="font-mono-num px-4 py-3 text-[#F2F2ED]">{formatPrice(line.unit_price, quote.currency)}</td>
                  <td className="font-mono-num px-4 py-3 text-[#898989]">{Number(line.tax_percent)}%</td>
                  <td className="font-mono-num px-4 py-3 pr-5 font-semibold text-[#F2F2ED]">
                    {formatPrice(line.total, quote.currency)}
                  </td>
                </tr>
              ))}
            </DataTable>

            {/* Backend-computed Monetary Totals */}
            <div className="ml-auto w-full max-w-xs space-y-2 rounded-2xl border border-white/8 bg-[#000000] p-4 text-sm">
              <div className="flex justify-between">
                <span className="text-[#898989]">Subtotal</span>
                <span className="font-mono-num text-[#F2F2ED]">{formatPrice(quote.subtotal, quote.currency)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#898989]">Discount ({Number(quote.discount_percent)}%)</span>
                <span className="font-mono-num text-[#F2F2ED]">−{formatPrice(quote.discount, quote.currency)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#898989]">Tax</span>
                <span className="font-mono-num text-[#F2F2ED]">{formatPrice(quote.tax, quote.currency)}</span>
              </div>
              <div className="flex justify-between border-t border-white/10 pt-2.5 text-base font-bold">
                <span className="text-[#F2F2ED]">Grand Total</span>
                <span className="font-mono-num text-[#F2F2ED]">{formatPrice(quote.total, quote.currency)}</span>
              </div>
            </div>

            {approved && (
              <div className="rounded-xl border border-[#F2F2ED]/25 bg-[#F2F2ED]/10 p-3.5 text-xs text-[#F2F2ED]">
                <p className="font-semibold">Approved and inventory reserved</p>
                <p className="mt-0.5 text-[#F2F2ED]/80">
                  A follow-up reminder was scheduled for {quote.customer_name}.
                </p>
              </div>
            )}

            <PaymentPanel quotation={quote} canPay={false} />

            <div className="flex flex-wrap items-center gap-2.5 border-t border-white/8 pt-4">
              {owner && quote.status === 'PENDING_APPROVAL' && (
                <>
                  <Button variant="primary" icon={<Check className="h-4 w-4" />} onClick={() => { setError(undefined); setConfirmAction('approve') }}>
                    Approve quotation
                  </Button>
                  <Button variant="danger" icon={<X className="h-4 w-4" />} onClick={() => { setError(undefined); setConfirmAction('reject') }}>
                    Reject
                  </Button>
                </>
              )}
              {!owner && quote.status === 'PENDING_APPROVAL' && (
                <p className="text-xs text-[#898989]">A business owner must approve or reject this quotation.</p>
              )}
              {(!approved || owner) && (
                <Button
                  variant="secondary"
                  disabled={busy}
                  icon={<SquarePen className="h-4 w-4" />}
                  onClick={() => {
                    setError(undefined)
                    setEditing(true)
                  }}
                >
                  {approved ? 'Revise quotation' : 'Edit quotation'}
                </Button>
              )}
              {approved && (
                <Link to="/follow-ups" className="ml-auto text-xs font-medium text-[#F2F2ED] hover:underline">
                  View follow-ups →
                </Link>
              )}
            </div>
          </>
        )}

        {!confirmAction && <ErrorNotice error={error} />}
      </CardBody>

      <ConfirmDialog
        open={confirmAction !== null}
        onClose={() => setConfirmAction(null)}
        onConfirm={() => void decide()}
        title={confirmAction === 'approve' ? 'Approve quotation & reserve stock?' : 'Reject this quotation?'}
        description={
          confirmAction === 'approve'
            ? 'The backend will verify current stock in a locked transaction and reserve quantities for this revision.'
            : 'This revision will be marked rejected and inventory will remain unreserved.'
        }
        confirmLabel={confirmAction === 'approve' ? 'Confirm approval' : 'Confirm rejection'}
        tone={confirmAction === 'approve' ? 'primary' : 'danger'}
        loading={busy}
        feedback={Boolean(error) && <ErrorNotice error={error} />}
      />
    </Card>
  )
}

function QuotePdfSection({ quote, onReload }: { quote: Quote; onReload: () => Promise<void> }) {
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState<unknown>()
  const approved = quote.status === 'APPROVED'
  const draft = quote.status === 'PENDING_APPROVAL'
  const rejected = quote.status === 'REJECTED'
  const preview = draft ? 'draft' : rejected ? 'rejected' : undefined
  const suffix = preview ? `-${preview}` : ''
  const filename = `${quote.number}-r${quote.version}${suffix}.pdf`
  const downloadLabel = draft ? 'Download draft PDF' : rejected ? 'Download rejected PDF' : 'Download PDF'
  let description = filename
  if (draft) {
    description = 'The draft PDF is marked pending approval.'
  } else if (rejected) {
    description = 'This PDF is marked rejected and is available for reference.'
  } else if (quote.pdf_status === 'FAILED' && !error) {
    description = 'PDF generation failed. Downloading again retries it.'
  }

  async function downloadPdf() {
    setDownloading(true)
    setError(undefined)
    try {
      const blob = await quotationsApi.downloadPdf(quote.id, { version: quote.version, preview })
      if (blob.type !== 'application/pdf' || !blob.size) {
        throw new Error('The server did not return a quotation PDF. Please try again.')
      }

      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      document.body.append(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      if (approved && quote.pdf_status !== 'READY') await onReload()
    } catch (err) {
      setError(err)
    } finally {
      setDownloading(false)
    }
  }

  return (
    <section aria-label="Quotation PDF" className="space-y-3 rounded-xl border border-white/10 bg-[#000000] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-[#F2F2ED]">Quotation PDF</h3>
          <p className="text-xs text-[#898989]">{description}</p>
        </div>
        <Button
          variant="primary"
          size="sm"
          disabled={!approved && !draft && !rejected}
          loading={downloading}
          icon={<ArrowDownToLine className="h-4 w-4" />}
          onClick={() => void downloadPdf()}
        >
          {downloading ? 'Preparing PDF…' : downloadLabel}
        </Button>
      </div>
      <ErrorNotice error={error} />
    </section>
  )
}

function QuoteEditor({
  quote,
  products,
  maximum,
  onCancel,
  onSaved,
}: {
  quote: Quote
  products: Product[]
  maximum?: number
  onCancel: () => void
  onSaved: () => Promise<void>
}) {
  const [lines, setLines] = useState(
    quote.items.map((line) => ({ id: line.product_id, name: line.name, quantity: String(line.quantity) })),
  )
  const [addId, setAddId] = useState('')
  const [discount, setDiscount] = useState(quote.discount_percent)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()

  async function save(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(undefined)
    try {
      await quotationsApi.update(quote.id, {
        version: quote.version,
        discount_percent: discount,
        items: lines.map((line) => ({ product_id: line.id, quantity: Number(line.quantity) })),
      })
      await onSaved()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  function addProduct() {
    const product = products.find((p) => String(p.id) === addId)
    if (product) setLines((prev) => [...prev, { id: product.id, name: product.name, quantity: '1' }])
    setAddId('')
  }

  return (
    <form onSubmit={save} className="space-y-4 rounded-2xl border border-white/10 bg-[#000000] p-4">
      {quote.status === 'APPROVED' && (
        <div className="rounded-xl border border-[#F2F2ED]/30 bg-[#F2F2ED]/10 p-3 text-xs text-[#F2F2ED]">
          Saving a revision on an approved quotation releases its reserved stock and requires fresh owner approval.
        </div>
      )}

      <div className="space-y-2">
        {lines.map((line) => (
          <div key={line.id} className="flex items-center gap-3">
            <span className="flex-1 text-sm font-medium text-[#F2F2ED]">{line.name}</span>
            <Input
              aria-label={`Quantity for ${line.name}`}
              type="number"
              required
              min={1}
              max={100000}
              step={1}
              value={line.quantity}
              onChange={(e) =>
                setLines((prev) =>
                  prev.map((item) => (item.id === line.id ? { ...item, quantity: e.target.value } : item)),
                )
              }
              className="w-28"
            />
            <button
              type="button"
              aria-label={`Remove ${line.name}`}
              onClick={() => setLines((prev) => prev.filter((item) => item.id !== line.id))}
              className="rounded-lg p-2 text-[#898989] hover:bg-white/6 hover:text-[#F2F2ED]"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>

      <div className="grid gap-4 sm:grid-cols-12">
        <div className="sm:col-span-8">
          <Field label="Add catalogue product">
            <div className="flex gap-2">
              <Select value={addId} onChange={(e) => setAddId(e.target.value)}>
                <option value="">Choose a product</option>
                {products
                  .filter((p) => !lines.some((line) => line.id === p.id))
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} · {p.sku}
                    </option>
                  ))}
              </Select>
              <Button variant="secondary" disabled={!addId || lines.length >= 30} onClick={addProduct}>
                <Plus className="h-4 w-4" /> Add
              </Button>
            </div>
          </Field>
        </div>
        <div className="sm:col-span-4">
          <Field label="Discount %" hint={maximum !== undefined ? `Max ${maximum}%` : undefined}>
            <Input
              type="number"
              required
              min={0}
              max={maximum}
              step="0.01"
              value={discount}
              onChange={(e) => setDiscount(e.target.value)}
            />
          </Field>
        </div>
      </div>

      <ErrorNotice error={error} />

      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={busy} disabled={!lines.length}>
          Save & recalculate
        </Button>
      </div>
    </form>
  )
}
