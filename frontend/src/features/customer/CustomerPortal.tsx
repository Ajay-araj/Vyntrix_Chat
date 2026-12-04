import { useState } from 'react'
import type { FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowDownToLine,
  Check,
  ClipboardList,
  Compass,
  MapPin,
  MessageSquare,
  Mic,
  Search,
  Send,
  ShoppingBag,
  Sparkles,
  Store,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import type { ShopRecommendation } from '../../api/chat.api'
import { ApiError } from '../../api/client'
import type { Account, Quote } from '../../api/client'
import { customerPortalApi } from '../../api/customerPortal.api'
import { quotationsApi } from '../../api/quotations.api'
import { useToast } from '../../hooks/useToast'
import { PaymentPanel } from '../../components/domain/PaymentPanel'
import { ProductCard } from '../../components/domain/ProductCard'
import { ShopCard } from '../../components/domain/ShopCard'
import { Badge, StatusPill } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card, CardBody, CardHeader } from '../../components/ui/Card'
import { Field, Input, Textarea } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { PageHeader } from '../../components/ui/PageHeader'
import { EmptyState, ErrorNotice, LoadingState } from '../../components/ui/States'
import { formatDate, formatPrice } from '../../lib/format'

export function CustomerSearchPage() {
  const queryClient = useQueryClient()
  const { push } = useToast()
  const [queryText, setQueryText] = useState('')
  const [submittedQuery, setSubmittedQuery] = useState('')
  const [locationText, setLocationText] = useState('')
  const [enquiryShop, setEnquiryShop] = useState<ShopRecommendation | null>(null)
  const [enquiryMessage, setEnquiryMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<unknown>()

  const searchQuery = useQuery({
    queryKey: ['customer-search', submittedQuery, locationText],
    queryFn: ({ signal }) => customerPortalApi.search(submittedQuery, locationText || undefined, signal),
    enabled: Boolean(submittedQuery.trim()),
    retry: false,
  })

  function submitSearch(e: FormEvent) {
    e.preventDefault()
    if (!queryText.trim()) return
    setSubmittedQuery(queryText.trim())
  }

  async function sendShopEnquiry(e: FormEvent) {
    e.preventDefault()
    if (!enquiryShop) return
    setSending(true)
    setSendError(undefined)
    try {
      await customerPortalApi.submitEnquiry({
        business_id: enquiryShop.business_id,
        message: enquiryMessage,
      })
      setEnquiryShop(null)
      setEnquiryMessage('')
      await queryClient.invalidateQueries({ queryKey: ['customer-enquiries'] })
      push({ variant: 'success', title: 'Enquiry sent to business' })
    } catch (err) {
      setSendError(err)
    } finally {
      setSending(false)
    }
  }

  const result = searchQuery.data

  return (
    <div className="space-y-6">
      <PageHeader
        title="Find Products & Verified Shops"
        description="Search naturally by product names, quantities, and specifications—or use the AI & Voice assistant."
        actions={
          <Link to="/chat">
            <Button variant="primary" icon={<Mic className="h-4 w-4" />}>
              Voice & AI Search
            </Button>
          </Link>
        }
      />

      <Card className="border-[#F2F2ED]/25">
        <CardBody>
          <form onSubmit={submitSearch} className="grid gap-3 md:grid-cols-12">
            <div className="relative md:col-span-7">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#F2F2ED]" />
              <Input
                value={queryText}
                onChange={(e) => setQueryText(e.target.value)}
                placeholder='Try "I need 20 bags of cement and 10 PVC pipes"'
                className="pl-10"
              />
            </div>
            <div className="relative md:col-span-3">
              <MapPin className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#898989]" />
              <Input
                value={locationText}
                onChange={(e) => setLocationText(e.target.value)}
                placeholder="City or area (optional)"
                className="pl-10"
              />
            </div>
            <div className="md:col-span-2">
              <Button type="submit" variant="primary" className="w-full" loading={searchQuery.isFetching}>
                Search
              </Button>
            </div>
          </form>

          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-[#898989]">
            <span>Examples:</span>
            {['20 bags of cement and 10 PVC pipes', 'LED ceiling fan 48 inch', 'Copper wiring 2.5mm'].map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => {
                  setQueryText(ex)
                  setSubmittedQuery(ex)
                }}
                className="rounded-full border border-white/10 bg-[#111111] px-2.5 py-1 hover:border-[#F2F2ED]/40 hover:text-[#F2F2ED]"
              >
                {ex}
              </button>
            ))}
          </div>
        </CardBody>
      </Card>

      <ErrorNotice error={searchQuery.error} retry={() => searchQuery.refetch()} />
      {searchQuery.isLoading && <LoadingState text="Searching verified catalogues & shops…" />}

      {!submittedQuery && (
        <Card>
          <EmptyState
            icon={<Compass className="h-5 w-5" />}
            title="Start with a product request"
            description="Enter quantities and product details above, or launch Voice & AI Search to speak in Kannada, Hindi, or English."
          />
        </Card>
      )}

      {result && (
        <div className="space-y-6">
          {result.interpreted_items.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[#898989]">Understood request:</span>
              {result.interpreted_items.map((item, idx) => (
                <Badge key={idx} tone="accent">
                  <Sparkles className="h-3 w-3" />
                  {item.quantity ? `${item.quantity} ${item.unit ?? ''} ` : ''}
                  {item.requested}
                </Badge>
              ))}
            </div>
          )}

          {result.shops.length > 0 && (
            <section className="space-y-3">
              <h2 className="font-display text-lg font-semibold text-[#F2F2ED]">Recommended Shops</h2>
              <div className="grid gap-4 md:grid-cols-2">
                {result.shops.map((shop) => (
                  <ShopCard
                    key={shop.business_id}
                    shop={shop}
                    onSendEnquiry={(chosen) => {
                      setEnquiryShop(chosen)
                      setEnquiryMessage(submittedQuery)
                    }}
                  />
                ))}
              </div>
            </section>
          )}

          <section className="space-y-3">
            <h2 className="font-display text-lg font-semibold text-[#F2F2ED]">Matched Products</h2>
            {result.products.length > 0 ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {result.products.map((prod) => (
                  <ProductCard key={`${prod.business_id ?? 0}-${prod.id}`} product={prod} businessName={prod.business_name} />
                ))}
              </div>
            ) : (
              <Card>
                <EmptyState title="No matching products returned" description="Try refining your wording or ask the AI assistant." />
              </Card>
            )}
          </section>
        </div>
      )}

      <Modal
        open={enquiryShop !== null}
        onClose={() => setEnquiryShop(null)}
        title={`Send enquiry to ${enquiryShop?.business_name ?? ''}`}
        description="Your request will be queued for live stock verification and quotation."
      >
        <form onSubmit={sendShopEnquiry} className="space-y-4">
          <Field label="Your request">
            <Textarea
              required
              minLength={2}
              value={enquiryMessage}
              onChange={(e) => setEnquiryMessage(e.target.value)}
            />
          </Field>
          <ErrorNotice error={sendError} />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEnquiryShop(null)} disabled={sending}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={sending} icon={<Send className="h-4 w-4" />}>
              Submit enquiry
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  )
}

export function CustomerShopsPage() {
  const shopsQuery = useQuery({
    queryKey: ['customer-nearby-shops'],
    queryFn: ({ signal }) => customerPortalApi.nearbyShops(undefined, signal),
    retry: false,
  })

  return (
    <div className="space-y-6">
      <PageHeader
        title="Nearby Shops"
        description="Explore verified businesses, live stock availability, and distances."
      />
      <ErrorNotice error={shopsQuery.error} retry={() => shopsQuery.refetch()} />
      {shopsQuery.isLoading && <LoadingState text="Finding nearby businesses…" />}
      {shopsQuery.data && shopsQuery.data.length === 0 && (
        <Card>
          <EmptyState icon={<Store className="h-5 w-5" />} title="No shops available yet" />
        </Card>
      )}
      {shopsQuery.data && shopsQuery.data.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2">
          {shopsQuery.data.map((shop) => (
            <ShopCard key={shop.business_id} shop={shop} />
          ))}
        </div>
      )}
    </div>
  )
}

export function CustomerEnquiriesPage({ account }: { account: Account }) {
  const queryClient = useQueryClient()
  const { push } = useToast()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [submitError, setSubmitError] = useState<unknown>()

  const query = useQuery({
    queryKey: ['customer-enquiries', account.id],
    queryFn: ({ signal }) => customerPortalApi.listEnquiries(signal),
    retry: false,
  })

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!message.trim()) return
    setBusy(true)
    setSubmitError(undefined)
    try {
      await customerPortalApi.submitEnquiry({ message: message.trim() })
      setMessage('')
      await queryClient.invalidateQueries({ queryKey: ['customer-enquiries'] })
      push({ variant: 'success', title: 'Enquiry submitted' })
    } catch (err) {
      setSubmitError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="My Enquiries" description="Submit product requests and track status updates." />

      <Card>
        <CardHeader title="Submit a New Enquiry" icon={<MessageSquare className="h-4 w-4" />} />
        <CardBody>
          <form onSubmit={submit} className="space-y-3">
            <Field label="Describe what you need">
              <Textarea
                required
                minLength={2}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="e.g. 20 bags of cement and 10 PVC pipes 15mm"
              />
            </Field>
            <ErrorNotice error={submitError} />
            <div className="flex justify-end">
              <Button type="submit" variant="primary" loading={busy} icon={<Send className="h-4 w-4" />}>
                Send enquiry
              </Button>
            </div>
          </form>
        </CardBody>
      </Card>

      <ErrorNotice error={query.error} retry={() => query.refetch()} />
      {query.isLoading && <LoadingState text="Loading your enquiries…" />}
      {query.data && query.data.length === 0 && (
        <Card>
          <EmptyState title="No enquiries submitted yet" />
        </Card>
      )}
      {query.data && query.data.length > 0 && (
        <div className="grid gap-4">
          {query.data.map((enq) => (
            <Card key={enq.id}>
              <CardHeader
                title={enq.reference}
                description={formatDate(enq.created_at)}
                action={<StatusPill value={enq.state} />}
              />
              <CardBody>
                <p className="text-sm text-[#F2F2ED]">{enq.message}</p>
              </CardBody>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}

export function CustomerQuotationsPage() {
  const queryClient = useQueryClient()
  const { push } = useToast()
  const [busyId, setBusyId] = useState<number | null>(null)
  const [changeQuote, setChangeQuote] = useState<Quote | null>(null)
  const [note, setNote] = useState('')
  const [actionError, setActionError] = useState<unknown>()

  const quotesQuery = useQuery({
    queryKey: ['customer-quotations'],
    queryFn: ({ signal }) => customerPortalApi.listQuotations(signal),
    retry: false,
  })

  async function accept(quote: Quote) {
    setBusyId(quote.id)
    setActionError(undefined)
    try {
      await quotationsApi.acceptAsCustomer(quote.id, quote.version)
      await queryClient.invalidateQueries({ queryKey: ['customer-quotations'] })
      push({ variant: 'success', title: 'Quotation accepted' })
    } catch (err) {
      setActionError(err)
    } finally {
      setBusyId(null)
    }
  }

  async function sendChanges(e: FormEvent) {
    e.preventDefault()
    if (!changeQuote) return
    setBusyId(changeQuote.id)
    setActionError(undefined)
    try {
      await quotationsApi.requestChangesAsCustomer(changeQuote.id, note)
      setChangeQuote(null)
      setNote('')
      await queryClient.invalidateQueries({ queryKey: ['customer-quotations'] })
      push({ variant: 'info', title: 'Change request sent' })
    } catch (err) {
      setActionError(err)
    } finally {
      setBusyId(null)
    }
  }

  async function downloadPdf(quote: Quote) {
    try {
      const blob = await quotationsApi.downloadPdf(quote.id)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${quote.number}-r${quote.version}.pdf`
      a.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (err) {
      setActionError(err)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="My Quotations" description="Review verified quotes, accept terms, download PDFs, or pay online." />
      <ErrorNotice error={quotesQuery.error ?? actionError} retry={quotesQuery.error ? () => quotesQuery.refetch() : undefined} />
      {quotesQuery.isLoading && <LoadingState text="Loading quotations…" />}
      {quotesQuery.data && quotesQuery.data.length === 0 && (
        <Card>
          <EmptyState icon={<ClipboardList className="h-5 w-5" />} title="No quotations available yet" />
        </Card>
      )}
      {quotesQuery.data?.map((quote) => (
        <Card key={quote.id}>
          <CardHeader
            title={quote.number}
            description={`Valid until ${formatDate(quote.valid_until)} · Total ${formatPrice(quote.total, quote.currency)}`}
            action={<StatusPill value={quote.customer_acceptance_status ?? quote.status} />}
          />
          <CardBody className="space-y-4">
            <PaymentPanel quotation={quote} canPay />
            <div className="flex flex-wrap gap-2.5">
              {quote.status === 'APPROVED' && quote.customer_acceptance_status !== 'ACCEPTED' && (
                <>
                  <Button
                    variant="primary"
                    size="sm"
                    loading={busyId === quote.id}
                    icon={<Check className="h-4 w-4" />}
                    onClick={() => void accept(quote)}
                  >
                    Accept quotation
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setChangeQuote(quote)}>
                    Request changes
                  </Button>
                </>
              )}
              {quote.status === 'APPROVED' && (
                <Button variant="secondary" size="sm" icon={<ArrowDownToLine className="h-4 w-4" />} onClick={() => void downloadPdf(quote)}>
                  Download PDF
                </Button>
              )}
            </div>
          </CardBody>
        </Card>
      ))}

      <Modal
        open={changeQuote !== null}
        onClose={() => setChangeQuote(null)}
        title={`Request changes for ${changeQuote?.number ?? ''}`}
      >
        <form onSubmit={sendChanges} className="space-y-4">
          <Field label="What would you like adjusted?">
            <Textarea required minLength={3} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setChangeQuote(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={busyId === changeQuote?.id}>
              Submit request
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  )
}

export function CustomerOrdersPage() {
  const ordersQuery = useQuery({
    queryKey: ['customer-orders'],
    queryFn: ({ signal }) => customerPortalApi.listOrders(signal),
    retry: false,
  })

  const endpointMissing =
    ordersQuery.error instanceof ApiError && ordersQuery.error.code === 'endpoint_not_available'

  return (
    <div className="space-y-6">
      <PageHeader title="My Orders & Tracking" description="Monitor approved orders, fulfillment progress, and payment receipts." />
      {!endpointMissing && <ErrorNotice error={ordersQuery.error} retry={() => ordersQuery.refetch()} />}
      {endpointMissing && (
        <Card>
          <EmptyState
            icon={<ShoppingBag className="h-5 w-5" />}
            title="Order tracking API awaiting activation"
            description="Once the backend enables /api/v1/customer/orders, live order history and tracking milestones will appear here."
          />
        </Card>
      )}
      {ordersQuery.isLoading && <LoadingState text="Loading order history…" />}
      {ordersQuery.data && ordersQuery.data.length === 0 && (
        <Card>
          <EmptyState icon={<ShoppingBag className="h-5 w-5" />} title="No orders placed yet" />
        </Card>
      )}
      {ordersQuery.data?.map((order) => (
        <Card key={order.id}>
          <CardHeader
            title={order.order_number}
            description={`${order.business_name} · ${formatDate(order.created_at)}`}
            action={<StatusPill value={order.status} />}
          />
          <CardBody className="space-y-3">
            <p className="text-xs text-[#F2F2ED]">Tracking milestone: {order.tracking_step}</p>
            <div className="flex items-center justify-between border-t border-white/8 pt-3 text-sm">
              <span className="text-[#898989]">Order total</span>
              <span className="font-mono-num font-bold text-[#F2F2ED]">{formatPrice(order.total, order.currency)}</span>
            </div>
          </CardBody>
        </Card>
      ))}
    </div>
  )
}
