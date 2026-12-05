import { useState } from 'react'
import type { FormEvent } from 'react'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDownLeft, ArrowUpRight, Boxes, Plus, Search, SlidersHorizontal, X } from 'lucide-react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import type { Product } from '../../api/client'
import { inventoryApi } from '../../api/inventory.api'
import { productsApi } from '../../api/products.api'
import { useToast } from '../../hooks/useToast'
import { Badge, StatusPill } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card, CardBody, CardHeader } from '../../components/ui/Card'
import { Field, Input } from '../../components/ui/Input'
import { PageHeader } from '../../components/ui/PageHeader'
import { EmptyState, ErrorNotice, LoadingState } from '../../components/ui/States'
import { DataTable } from '../../components/ui/Table'
import { formatDateTime, formatLabel, formatPrice } from '../../lib/format'
import { ProductFormModal } from '../catalogue/CataloguePage'

const PAGE_SIZE = 50

export function InventoryPage({ currency, owner }: { currency?: string; owner: boolean }) {
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [adding, setAdding] = useState(false)
  const lowOnly = params.get('low') === 'true'

  const productsQuery = useInfiniteQuery({
    queryKey: ['products', 'inventory', search.trim(), lowOnly],
    queryFn: ({ signal, pageParam }) => productsApi.list({ search, low: lowOnly, limit: PAGE_SIZE, offset: pageParam }, signal),
    initialPageParam: 0,
    getNextPageParam: (lastPage, _pages, offset) => lastPage.length === PAGE_SIZE ? offset + PAGE_SIZE : undefined,
    refetchOnMount: 'always',
  })
  const summaryQuery = useQuery({
    queryKey: ['inventory-summary'],
    queryFn: ({ signal }) => inventoryApi.summary(signal),
    refetchOnMount: 'always',
  })

  const detailQuery = useQuery({
    queryKey: ['product', id],
    queryFn: ({ signal }) => productsApi.get(id!, signal),
    enabled: Boolean(id),
    refetchOnMount: 'always',
  })

  const items = productsQuery.data?.pages.flat() ?? []
  const selected = detailQuery.data
  const summary = summaryQuery.data
  const noProducts = summary?.total_products === 0
  const filterSuffix = lowOnly ? '?low=true' : ''

  async function refreshStock(productId: number) {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['products'] }),
      queryClient.invalidateQueries({ queryKey: ['inventory-summary'] }),
      queryClient.invalidateQueries({ queryKey: ['product', String(productId)] }),
      queryClient.invalidateQueries({ queryKey: ['stock-history', productId] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
    ])
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory Management"
        description="Track stock by product. Available stock is on hand minus units reserved for quotations."
        actions={owner && (
          <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>
            Add product
          </Button>
        )}
      />

      {/* Summary Indicators */}
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="surface-card rounded-2xl p-4">
          <p className="text-xs text-[#898989]">Active products</p>
          <p className="font-mono-num mt-1.5 text-2xl font-bold text-[#F2F2ED]">{summary?.active_products ?? '—'}</p>
        </div>
        <div className="surface-card rounded-2xl p-4">
          <p className="text-xs text-[#898989]">Products with reservations</p>
          <p className="font-mono-num mt-1.5 text-2xl font-bold text-[#F2F2ED]">{summary?.reserved_products ?? '—'}</p>
        </div>
        <div className="surface-card rounded-2xl p-4">
          <p className="text-xs text-[#898989]">Low stock items</p>
          <p className="font-mono-num mt-1.5 text-2xl font-bold text-[#F2F2ED]">{summary?.low_stock_products ?? '—'}</p>
        </div>
        <div className="surface-card rounded-2xl p-4">
          <p className="text-xs text-[#898989]">Out of stock</p>
          <p className="font-mono-num mt-1.5 text-2xl font-bold text-[#F2F2ED]">{summary?.out_of_stock_products ?? '—'}</p>
        </div>
      </div>

      <ErrorNotice error={summaryQuery.error} retry={() => void summaryQuery.refetch()} />
      <ErrorNotice error={productsQuery.error} retry={() => void productsQuery.refetch()} />
      <ErrorNotice error={detailQuery.error} retry={() => void detailQuery.refetch()} />

      {selected && (
        <InventoryDetailPanel
          key={selected.id}
          product={selected}
          owner={owner}
          closeTo={`/inventory${filterSuffix}`}
          onUpdated={() => refreshStock(selected.id)}
        />
      )}

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/8 px-5 py-4">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#898989]" />
            <Input
              aria-label="Filter inventory"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search SKU or product name…"
              className="pl-9"
            />
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-white/10 bg-[#000000] px-3 py-2 text-xs text-[#F2F2ED]">
            <input
              type="checkbox"
              checked={lowOnly}
              onChange={(e) => setParams(e.target.checked ? { low: 'true' } : {})}
              className="accent-[#F2F2ED]"
            />
            Low stock & out of stock only
          </label>
        </div>

        {productsQuery.isPending ? <LoadingState text="Loading stock ledger…" /> : productsQuery.data && (
          items.length === 0 ? (
            <EmptyState
              title={noProducts ? 'No products in inventory yet' : 'No products match these filters'}
              description={noProducts ? (owner
                ? 'Add a catalogue product and enter its actual opening stock.'
                : 'Ask a workspace owner to add a catalogue product.') : undefined}
              icon={<Boxes className="h-5 w-5" />}
              action={!noProducts && (
                <Button variant="ghost" size="sm" onClick={() => { setSearch(''); setParams({}) }}>Clear filters</Button>
              )}
            />
          ) : (
          <DataTable headers={['Product', 'On hand', 'Reserved', 'Available', 'Reorder level', 'Rate', 'Status', '']}>
            {items.map((row) => {
              const status = !row.active
                ? 'INACTIVE'
                : row.available === 0
                  ? 'OUT_OF_STOCK'
                  : row.available <= row.min_stock
                    ? 'LOW_STOCK'
                    : 'AVAILABLE'
              return (
                <tr key={row.id} className={selected?.id === row.id ? 'bg-[#F2F2ED]/8' : 'hover:bg-white/[0.02]'}>
                  <td className="px-4 py-3.5 pl-5">
                    <Link to={`/inventory/${row.id}${filterSuffix}`} className="font-medium text-[#F2F2ED] hover:underline">
                      {row.name}
                    </Link>
                    <p className="text-xs text-[#898989]">{row.sku}</p>
                  </td>
                  <td className="font-mono-num px-4 py-3.5 text-[#F2F2ED]">{row.on_hand}</td>
                  <td className="font-mono-num px-4 py-3.5 text-[#F2F2ED]">{row.reserved}</td>
                  <td className="font-mono-num px-4 py-3.5 font-semibold text-[#F2F2ED]">
                    {row.available} {row.unit}
                  </td>
                  <td className="font-mono-num px-4 py-3.5 text-[#898989]">{row.min_stock}</td>
                  <td className="font-mono-num px-4 py-3.5 text-[#898989]">{formatPrice(row.unit_price, currency)}</td>
                  <td className="px-4 py-3.5">
                    <StatusPill value={status} />
                  </td>
                  <td className="px-4 py-3.5 pr-5 text-right">
                    <Link to={`/inventory/${row.id}${filterSuffix}`} className="text-xs font-medium text-[#F2F2ED] hover:underline">
                      Inspect
                    </Link>
                  </td>
                </tr>
              )
            })}
          </DataTable>
        ))}
        {productsQuery.hasNextPage && (
          <div className="flex justify-center border-t border-white/8 p-4">
            <Button loading={productsQuery.isFetchingNextPage} onClick={() => void productsQuery.fetchNextPage()}>
              Load more products
            </Button>
          </div>
        )}
      </Card>
      {owner && adding && (
        <ProductFormModal
          open
          currency={currency}
          onClose={() => setAdding(false)}
          onSaved={async (product) => {
            setAdding(false)
            setSearch('')
            queryClient.setQueryData(['product', String(product.id)], product)
            navigate(`/inventory/${product.id}`)
            await refreshStock(product.id)
          }}
        />
      )}
    </div>
  )
}

function InventoryDetailPanel({
  product,
  owner,
  closeTo,
  onUpdated,
}: {
  product: Product
  owner: boolean
  closeTo: string
  onUpdated: () => Promise<void>
}) {
  const { push } = useToast()
  const [adjusting, setAdjusting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()

  const historyQuery = useQuery({
    queryKey: ['stock-history', product.id],
    queryFn: ({ signal }) => inventoryApi.stockHistory(product.id, signal),
    refetchOnMount: 'always',
  })

  async function saveStock(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    setBusy(true)
    setError(undefined)
    try {
      await inventoryApi.adjustStock(product.id, {
        on_hand: Number(data.get('on_hand')),
        note: String(data.get('note')),
      })
      setAdjusting(false)
      await onUpdated()
      push({ variant: 'success', title: 'Stock adjustment recorded' })
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="border-[#F2F2ED]/30">
      <CardHeader
        title={`${product.name} · Stock Ledger`}
        description={`${product.sku} · Backend-enforced availability`}
        icon={<SlidersHorizontal className="h-4 w-4" />}
        action={
          <div className="flex items-center gap-2">
            {owner && !adjusting && (
              <Button variant="primary" size="sm" onClick={() => setAdjusting(true)}>
                Adjust physical stock
              </Button>
            )}
            <Link to={closeTo} aria-label="Close stock details" className="rounded-lg p-1.5 text-[#898989] hover:bg-white/8 hover:text-[#F2F2ED]">
              <X className="h-4 w-4" />
            </Link>
          </div>
        }
      />
      <CardBody className="space-y-5">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-white/8 bg-[#000000] p-3">
            <p className="text-xs text-[#898989]">Available</p>
            <p className="font-mono-num mt-1 text-lg font-bold text-[#F2F2ED]">{product.available}</p>
          </div>
          <div className="rounded-xl border border-white/8 bg-[#000000] p-3">
            <p className="text-xs text-[#898989]">Reserved</p>
            <p className="font-mono-num mt-1 text-lg font-bold text-[#F2F2ED]">{product.reserved}</p>
          </div>
          <div className="rounded-xl border border-white/8 bg-[#000000] p-3">
            <p className="text-xs text-[#898989]">On hand</p>
            <p className="font-mono-num mt-1 text-lg font-bold text-[#F2F2ED]">{product.on_hand}</p>
          </div>
          <div className="rounded-xl border border-white/8 bg-[#000000] p-3">
            <p className="text-xs text-[#898989]">Reorder threshold</p>
            <p className="font-mono-num mt-1 text-lg font-bold text-[#F2F2ED]">{product.min_stock}</p>
          </div>
        </div>

        {adjusting && (
          <form onSubmit={saveStock} className="grid gap-4 rounded-xl border border-white/10 bg-[#000000] p-4 sm:grid-cols-12">
            <div className="sm:col-span-4">
              <Field label="Physical stock on hand" hint={`Min ${product.reserved} (reserved)`}>
                <Input
                  name="on_hand"
                  type="number"
                  min={product.reserved}
                  max={1000000}
                  required
                  defaultValue={product.on_hand}
                />
              </Field>
            </div>
            <div className="sm:col-span-8">
              <Field label="Adjustment reason">
                <Input name="note" minLength={2} maxLength={300} required placeholder="e.g. Incoming shipment GRN-204" />
              </Field>
            </div>
            <div className="flex justify-end gap-2 sm:col-span-12">
              <Button variant="ghost" size="sm" onClick={() => setAdjusting(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={busy}>
                Save adjustment
              </Button>
            </div>
          </form>
        )}

        <ErrorNotice error={error ?? historyQuery.error} />

        <div>
          <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-[#898989]">
            Stock movements and reservations
          </h3>
          {historyQuery.isLoading && !historyQuery.data && <LoadingState text="Loading stock movements…" />}
          {historyQuery.data && historyQuery.data.length === 0 ? (
            <EmptyState title="No stock movements yet" description="Stock adjustments and quote reservations appear here." />
          ) : (
            <ul className="divide-y divide-white/6 rounded-xl border border-white/8 bg-[#000000] px-4">
              {historyQuery.data?.map((ev) => {
                const label = ev.kind === 'RESERVATION' ? 'Reserved for quotation'
                  : ev.kind === 'RELEASE' ? 'Quotation reservation released'
                    : formatLabel(ev.kind)
                return (
                  <li key={ev.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#F2F2ED]/15 text-[#F2F2ED]"
                      >
                        {ev.quantity_delta >= 0 ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
                      </span>
                      <div>
                        <p className="font-medium text-[#F2F2ED]">
                          {label}{' '}
                          <span className="font-mono-num text-[#F2F2ED]">
                            ({ev.quantity_delta > 0 ? `+${ev.quantity_delta}` : ev.quantity_delta})
                          </span>
                        </p>
                        <p className="text-[#898989]">{ev.note}</p>
                        {ev.quotation_id && <Link to={`/quotations/${ev.quotation_id}`} className="hover:underline">View quotation</Link>}
                      </div>
                    </div>
                    <div className="text-right">
                      <Badge tone="neutral">{ev.available_after} available after</Badge>
                      <p className="mt-1 text-[11px] text-[#898989]">{formatDateTime(ev.created_at)}</p>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </CardBody>
    </Card>
  )
}
