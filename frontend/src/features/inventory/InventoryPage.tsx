import { useState } from 'react'
import type { FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDownLeft, ArrowUpRight, Boxes, Search, SlidersHorizontal, X } from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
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

export function InventoryPage({ currency, owner }: { currency?: string; owner: boolean }) {
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const lowOnly = params.get('low') === 'true'

  const productsQuery = useQuery({
    queryKey: ['products', { search, lowOnly }],
    queryFn: ({ signal }) => productsApi.list({ search, low: lowOnly }, signal),
  })

  const detailQuery = useQuery({
    queryKey: ['product', id],
    queryFn: ({ signal }) => productsApi.get(id!, signal),
    enabled: Boolean(id),
  })

  const items = productsQuery.data ?? []
  const selected = detailQuery.data

  const totalOnHand = items.reduce((acc, p) => acc + p.on_hand, 0)
  const totalReserved = items.reduce((acc, p) => acc + p.reserved, 0)
  const lowCount = items.filter((p) => p.active && p.available <= p.min_stock && p.available > 0).length
  const outCount = items.filter((p) => p.active && p.available === 0).length

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory Management"
        description="Monitor physical on-hand stock, active quotation reservations, and ledger movements."
      />

      {/* Summary Indicators */}
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="surface-card rounded-2xl p-4">
          <p className="text-xs text-[#898989]">On-hand units</p>
          <p className="font-mono-num mt-1.5 text-2xl font-bold text-[#F2F2ED]">{totalOnHand}</p>
        </div>
        <div className="surface-card rounded-2xl p-4">
          <p className="text-xs text-[#898989]">Reserved for quotes</p>
          <p className="font-mono-num mt-1.5 text-2xl font-bold text-[#F2F2ED]">{totalReserved}</p>
        </div>
        <div className="surface-card rounded-2xl p-4">
          <p className="text-xs text-[#898989]">Low stock items</p>
          <p className="font-mono-num mt-1.5 text-2xl font-bold text-[#F2F2ED]">{lowCount}</p>
        </div>
        <div className="surface-card rounded-2xl p-4">
          <p className="text-xs text-[#898989]">Out of stock</p>
          <p className="font-mono-num mt-1.5 text-2xl font-bold text-[#F2F2ED]">{outCount}</p>
        </div>
      </div>

      <ErrorNotice error={productsQuery.error ?? detailQuery.error} retry={() => productsQuery.refetch()} />

      {selected && (
        <InventoryDetailPanel
          product={selected}
          owner={owner}
          onUpdated={async () => {
            await Promise.all([
              queryClient.invalidateQueries({ queryKey: ['products'] }),
              queryClient.invalidateQueries({ queryKey: ['product', id] }),
              queryClient.invalidateQueries({ queryKey: ['stock-history', selected.id] }),
            ])
          }}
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

        {productsQuery.isLoading && !productsQuery.data && <LoadingState text="Loading stock ledger…" />}

        {productsQuery.data && items.length === 0 ? (
          <EmptyState title="No inventory items found" icon={<Boxes className="h-5 w-5" />} />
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
                    <Link to={`/inventory/${row.id}`} className="font-medium text-[#F2F2ED] hover:text-[#F2F2ED]">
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
                    <Link to={`/inventory/${row.id}`} className="text-xs font-medium text-[#F2F2ED] hover:underline">
                      Inspect
                    </Link>
                  </td>
                </tr>
              )
            })}
          </DataTable>
        )}
      </Card>
    </div>
  )
}

function InventoryDetailPanel({
  product,
  owner,
  onUpdated,
}: {
  product: Product
  owner: boolean
  onUpdated: () => Promise<void>
}) {
  const { push } = useToast()
  const [adjusting, setAdjusting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()

  const historyQuery = useQuery({
    queryKey: ['stock-history', product.id],
    queryFn: ({ signal }) => inventoryApi.stockHistory(product.id, signal),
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
            <Link to="/inventory" aria-label="Close stock details" className="rounded-lg p-1.5 text-[#898989] hover:bg-white/8 hover:text-[#F2F2ED]">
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
            Transaction History (Incoming & Outgoing)
          </h3>
          {historyQuery.isLoading && !historyQuery.data && <LoadingState text="Loading stock movements…" />}
          {historyQuery.data && historyQuery.data.length === 0 ? (
            <EmptyState title="No stock movements yet" description="Stock adjustments and quote reservations appear here." />
          ) : (
            <ul className="divide-y divide-white/6 rounded-xl border border-white/8 bg-[#000000] px-4">
              {historyQuery.data?.map((ev) => {
                const incoming = ev.quantity_delta >= 0
                return (
                  <li key={ev.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`flex h-7 w-7 items-center justify-center rounded-lg ${
                          incoming ? 'bg-[#F2F2ED]/15 text-[#F2F2ED]' : 'bg-[#F2F2ED]/15 text-[#F2F2ED]'
                        }`}
                      >
                        {incoming ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
                      </span>
                      <div>
                        <p className="font-medium text-[#F2F2ED]">
                          {formatLabel(ev.kind)}{' '}
                          <span className="font-mono-num text-[#F2F2ED]">
                            ({ev.quantity_delta > 0 ? `+${ev.quantity_delta}` : ev.quantity_delta})
                          </span>
                        </p>
                        <p className="text-[#898989]">{ev.note}</p>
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
