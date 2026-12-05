import { useState } from 'react'
import type { FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { ImagePlus, LayoutGrid, List, Package, Plus, Search, SquarePen, Tag, Trash2, X } from 'lucide-react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ApiError } from '../../api/client'
import type { Product } from '../../api/client'
import { productsApi } from '../../api/products.api'
import { useToast } from '../../hooks/useToast'
import { ProductCard } from '../../components/domain/ProductCard'
import { StatusPill } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card, CardBody, CardHeader } from '../../components/ui/Card'
import { Field, Input, Select, Textarea } from '../../components/ui/Input'
import { ConfirmDialog, Modal } from '../../components/ui/Modal'
import { PageHeader } from '../../components/ui/PageHeader'
import { EmptyState, ErrorNotice, LoadingState } from '../../components/ui/States'
import { DataTable } from '../../components/ui/Table'
import { formatPrice } from '../../lib/format'

const productSchema = z.object({
  name: z.string().min(2, 'Product name is required').max(160),
  sku: z.string().min(1, 'SKU is required').max(40),
  category: z.string().min(1, 'Category is required').max(60),
  unit: z.string().min(1, 'Unit is required').max(24),
  unit_price: z.coerce.number().min(0).max(99999999.99),
  cost_price: z.string().optional(),
  tax_percent: z.coerce.number().min(0).max(100),
  min_stock: z.coerce.number().int().min(0).max(100000),
  on_hand: z.coerce.number().int().min(0).max(1000000).optional(),
  description: z.string().min(1, 'Description is required').max(400),
  active: z.boolean(),
})

export function CataloguePage({ currency, owner }: { currency?: string; owner: boolean }) {
  const { id } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { push } = useToast()
  const [params, setParams] = useSearchParams()

  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid')
  const [modalProduct, setModalProduct] = useState<Product | 'new' | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deleteError, setDeleteError] = useState<unknown>()

  const lowOnly = params.get('low') === 'true'

  const productsQuery = useQuery({
    queryKey: ['products', { search, category, lowOnly }],
    queryFn: ({ signal }) =>
      productsApi.list({ search, category, low: lowOnly }, signal),
  })

  const categoriesQuery = useQuery({
    queryKey: ['product-categories'],
    queryFn: ({ signal }) => productsApi.categories(signal),
  })

  const detailQuery = useQuery({
    queryKey: ['product', id],
    queryFn: ({ signal }) => productsApi.get(id!, signal),
    enabled: Boolean(id),
  })

  const items = productsQuery.data ?? []
  const selected = detailQuery.data

  async function invalidateAll() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['products'] }),
      queryClient.invalidateQueries({ queryKey: ['inventory-summary'] }),
      queryClient.invalidateQueries({ queryKey: ['product-categories'] }),
      id ? queryClient.invalidateQueries({ queryKey: ['product', id] }) : Promise.resolve(),
    ])
  }

  async function confirmDelete() {
    if (!deleteTarget) return
    setDeleteBusy(true)
    setDeleteError(undefined)
    try {
      await productsApi.remove(deleteTarget.id)
      setDeleteTarget(null)
      if (selected?.id === deleteTarget.id) navigate('/catalogue')
      await invalidateAll()
      push({ variant: 'success', title: 'Product removed from catalogue' })
    } catch (err) {
      setDeleteError(err)
    } finally {
      setDeleteBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Product Catalogue"
        description="Search SKUs, organize categories, manage aliases, and maintain catalogue pricing."
        actions={
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-xl border border-white/10 bg-[#000000] p-1">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                aria-label="Grid view"
                className={`rounded-lg p-1.5 ${viewMode === 'grid' ? 'bg-[#111111] text-[#F2F2ED]' : 'text-[#898989]'}`}
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                aria-label="Table view"
                className={`rounded-lg p-1.5 ${viewMode === 'table' ? 'bg-[#111111] text-[#F2F2ED]' : 'text-[#898989]'}`}
              >
                <List className="h-4 w-4" />
              </button>
            </div>
            {owner && (
              <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setModalProduct('new')}>
                Add product
              </Button>
            )}
          </div>
        }
      />

      <ErrorNotice error={productsQuery.error ?? detailQuery.error ?? deleteError} retry={() => productsQuery.refetch()} />

      {selected && (
        <ProductDetailCard
          product={selected}
          currency={currency}
          owner={owner}
          onEdit={() => setModalProduct(selected)}
          onDelete={() => setDeleteTarget(selected)}
          onUpdated={invalidateAll}
        />
      )}

      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-white/8 px-5 py-4">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#898989]" />
            <Input
              aria-label="Search catalogue"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search names, SKUs, or aliases…"
              className="pl-9"
            />
          </div>
          <Select
            aria-label="Filter by category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-48"
          >
            <option value="">All categories</option>
            {categoriesQuery.data?.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </Select>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-white/10 bg-[#000000] px-3 py-2 text-xs text-[#F2F2ED]">
            <input
              type="checkbox"
              checked={lowOnly}
              onChange={(e) => setParams(e.target.checked ? { low: 'true' } : {})}
              className="accent-[#F2F2ED]"
            />
            Low stock only
          </label>
        </div>

        {productsQuery.isLoading && !productsQuery.data && <LoadingState text="Loading catalogue…" />}

        {productsQuery.data && items.length === 0 ? (
          <EmptyState
            title="No matching products"
            description="Adjust your search or category filter, or add a new catalogue product."
            icon={<Package className="h-5 w-5" />}
          />
        ) : viewMode === 'grid' ? (
          <div className="grid gap-4 p-5 sm:grid-cols-2 xl:grid-cols-3">
            {items.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                currency={currency}
                to={`/catalogue/${product.id}`}
              />
            ))}
          </div>
        ) : (
          <DataTable headers={['Product', 'Category', 'Unit rate', 'Tax', 'Available', 'Status', '']}>
            {items.map((row) => {
              const status = !row.active
                ? 'INACTIVE'
                : row.available === 0
                  ? 'OUT_OF_STOCK'
                  : row.available <= row.min_stock
                    ? 'LOW_STOCK'
                    : 'AVAILABLE'
              return (
                <tr key={row.id} className="hover:bg-white/[0.02]">
                  <td className="px-4 py-3.5 pl-5">
                    <Link to={`/catalogue/${row.id}`} className="font-medium text-[#F2F2ED] hover:text-[#F2F2ED]">
                      {row.name}
                    </Link>
                    <p className="text-xs text-[#898989]">{row.sku}</p>
                  </td>
                  <td className="px-4 py-3.5 text-[#898989]">{row.category}</td>
                  <td className="font-mono-num px-4 py-3.5 text-[#F2F2ED]">
                    {formatPrice(row.unit_price, currency)} / {row.unit}
                  </td>
                  <td className="font-mono-num px-4 py-3.5 text-[#898989]">{Number(row.tax_percent)}%</td>
                  <td className="font-mono-num px-4 py-3.5 text-[#F2F2ED]">
                    {row.available} {row.unit}
                  </td>
                  <td className="px-4 py-3.5">
                    <StatusPill value={status} />
                  </td>
                  <td className="px-4 py-3.5 pr-5 text-right">
                    <Link to={`/catalogue/${row.id}`} className="text-xs font-medium text-[#F2F2ED] hover:underline">
                      Details
                    </Link>
                  </td>
                </tr>
              )
            })}
          </DataTable>
        )}
      </Card>

      <ProductFormModal
        open={modalProduct !== null}
        product={modalProduct === 'new' ? undefined : modalProduct ?? undefined}
        currency={currency}
        onClose={() => setModalProduct(null)}
        onSaved={async (saved) => {
          setModalProduct(null)
          await invalidateAll()
          navigate(`/catalogue/${saved.id}`)
          push({ variant: 'success', title: 'Product saved' })
        }}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title="Delete product?"
        description={`Remove "${deleteTarget?.name ?? ''}" from the catalogue? If deletion is restricted by existing quotations, deactivate it instead.`}
        confirmLabel="Delete product"
        tone="danger"
        loading={deleteBusy}
      />
    </div>
  )
}

function ProductDetailCard({
  product,
  currency,
  owner,
  onEdit,
  onDelete,
  onUpdated,
}: {
  product: Product
  currency?: string
  owner: boolean
  onEdit: () => void
  onDelete: () => void
  onUpdated: () => Promise<void>
}) {
  const { push } = useToast()
  const [aliasText, setAliasText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()

  async function addAlias(e: FormEvent) {
    e.preventDefault()
    if (!aliasText.trim()) return
    setBusy(true)
    setError(undefined)
    try {
      await productsApi.addAlias(product.id, aliasText.trim())
      setAliasText('')
      await onUpdated()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  async function removeAlias(aliasId: number) {
    setBusy(true)
    setError(undefined)
    try {
      await productsApi.removeAlias(product.id, aliasId)
      await onUpdated()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  async function uploadImage(file?: File) {
    if (!file) return
    setBusy(true)
    setError(undefined)
    try {
      await productsApi.uploadImage(product.id, file)
      await onUpdated()
      push({ variant: 'success', title: 'Product image updated' })
    } catch (err) {
      if (err instanceof ApiError && err.code === 'endpoint_not_available') {
        setError('Image upload endpoint (/api/v1/products/{id}/image) is not enabled yet on the backend.')
      } else {
        setError(err)
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="border-[#F2F2ED]/30">
      <CardHeader
        title={product.name}
        description={`${product.sku} · ${product.category}`}
        icon={<Package className="h-4 w-4" />}
        action={
          <div className="flex items-center gap-2">
            {owner && (
              <>
                <Button variant="secondary" size="sm" icon={<SquarePen className="h-3.5 w-3.5" />} onClick={onEdit}>
                  Edit
                </Button>
                <Button variant="danger" size="sm" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={onDelete}>
                  Delete
                </Button>
              </>
            )}
            <Link to="/catalogue" aria-label="Close product detail" className="rounded-lg p-1.5 text-[#898989] hover:bg-white/8 hover:text-[#F2F2ED]">
              <X className="h-4 w-4" />
            </Link>
          </div>
        }
      />
      <CardBody className="space-y-5">
        <div className="grid gap-6 md:grid-cols-12">
          <div className="space-y-3 md:col-span-8">
            <p className="text-sm leading-relaxed text-[#F2F2ED]">{product.description}</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-white/8 bg-[#000000] p-3">
                <p className="text-[11px] text-[#898989]">Unit Price</p>
                <p className="font-mono-num mt-1 text-sm font-semibold text-[#F2F2ED]">
                  {formatPrice(product.unit_price, currency)}
                </p>
              </div>
              <div className="rounded-xl border border-white/8 bg-[#000000] p-3">
                <p className="text-[11px] text-[#898989]">Available</p>
                <p className="font-mono-num mt-1 text-sm font-semibold text-[#F2F2ED]">
                  {product.available} {product.unit}
                </p>
              </div>
              <div className="rounded-xl border border-white/8 bg-[#000000] p-3">
                <p className="text-[11px] text-[#898989]">Reserved</p>
                <p className="font-mono-num mt-1 text-sm font-semibold text-[#F2F2ED]">{product.reserved}</p>
              </div>
              <div className="rounded-xl border border-white/8 bg-[#000000] p-3">
                <p className="text-[11px] text-[#898989]">Tax Rate</p>
                <p className="font-mono-num mt-1 text-sm font-semibold text-[#F2F2ED]">{Number(product.tax_percent)}%</p>
              </div>
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-xl border border-white/8 bg-[#000000] p-4 md:col-span-4">
            {product.image_url ? (
              <img src={product.image_url} alt={product.name} className="h-28 w-full rounded-lg object-cover" />
            ) : (
              <div className="flex h-24 items-center justify-center rounded-lg border border-dashed border-white/15 text-xs text-[#898989]">
                No product image
              </div>
            )}
            {owner && (
              <label className="mt-3 inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/12 bg-[#202020] px-3 py-2 text-xs font-medium text-[#F2F2ED] hover:border-[#F2F2ED]/40">
                <ImagePlus className="h-3.5 w-3.5 text-[#F2F2ED]" />
                <span>Upload image</span>
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  disabled={busy}
                  onChange={(e) => void uploadImage(e.target.files?.[0])}
                />
              </label>
            )}
          </div>
        </div>

        {/* Product Aliases */}
        <div className="space-y-3 border-t border-white/8 pt-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#898989]">
            <Tag className="h-3.5 w-3.5 text-[#F2F2ED]" />
            Search & Natural Language Aliases
          </div>
          <div className="flex flex-wrap gap-2">
            {product.aliases.length > 0 ? (
              product.aliases.map((alias) => (
                <span
                  key={alias.id}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#111111] px-2.5 py-1 text-xs text-[#F2F2ED]"
                >
                  {alias.text}
                  {owner && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void removeAlias(alias.id)}
                      aria-label={`Remove alias ${alias.text}`}
                      className="text-[#898989] hover:text-[#F2F2ED]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </span>
              ))
            ) : (
              <span className="text-xs text-[#898989]">No aliases configured yet.</span>
            )}
          </div>
          {owner && (
            <form onSubmit={addAlias} className="flex max-w-md gap-2">
              <Input
                value={aliasText}
                maxLength={160}
                onChange={(e) => setAliasText(e.target.value)}
                placeholder="Add regional name or shorthand alias…"
              />
              <Button type="submit" variant="secondary" size="sm" loading={busy}>
                Add alias
              </Button>
            </form>
          )}
        </div>

        <ErrorNotice error={error} />
      </CardBody>
    </Card>
  )
}

export function ProductFormModal({
  open,
  product,
  currency,
  onClose,
  onSaved,
}: {
  open: boolean
  product?: Product
  currency?: string
  onClose: () => void
  onSaved: (product: Product) => Promise<void>
}) {
  const [serverError, setServerError] = useState<unknown>()
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof productSchema>>({
    resolver: zodResolver(productSchema) as never,
    values: {
      name: product?.name ?? '',
      sku: product?.sku ?? '',
      category: product?.category ?? '',
      unit: product?.unit ?? 'piece',
      unit_price: product ? Number(product.unit_price) : 0,
      cost_price: product?.cost_price ?? '',
      tax_percent: product ? Number(product.tax_percent) : 18,
      min_stock: product?.min_stock ?? 5,
      on_hand: product?.on_hand ?? 0,
      description: product?.description ?? '',
      active: product?.active ?? true,
    },
  })

  const onSubmit = handleSubmit(async (values) => {
    setServerError(undefined)
    try {
      const payload = {
        name: values.name,
        sku: values.sku,
        category: values.category,
        unit: values.unit,
        unit_price: values.unit_price,
        cost_price: values.cost_price?.trim() ? values.cost_price : null,
        tax_percent: values.tax_percent,
        min_stock: values.min_stock,
        description: values.description,
        active: values.active,
        ...(product ? {} : { on_hand: values.on_hand ?? 0 }),
      }
      const saved = product
        ? await productsApi.update(product.id, payload)
        : await productsApi.create(payload)
      await onSaved(saved)
    } catch (err) {
      setServerError(err)
    }
  })

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={product ? `Edit ${product.name}` : 'Add Catalogue Product'}
      description="All pricing, tax rates, and stock rules are validated and persisted by the backend."
      maxWidth="max-w-2xl"
    >
      <form onSubmit={onSubmit} className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Product name" error={errors.name?.message}>
            <Input {...register('name')} />
          </Field>
          <Field label="SKU" error={errors.sku?.message}>
            <Input {...register('sku')} />
          </Field>
          <Field label="Category" error={errors.category?.message}>
            <Input {...register('category')} />
          </Field>
          <Field label="Unit" error={errors.unit?.message}>
            <Input placeholder="bag, piece, meter" {...register('unit')} />
          </Field>
          <Field label={`Unit rate${currency ? ` (${currency})` : ''}`} error={errors.unit_price?.message}>
            <Input type="number" step="0.01" {...register('unit_price')} />
          </Field>
          <Field label="Cost price" hint="Optional" error={errors.cost_price?.message}>
            <Input type="number" step="0.01" {...register('cost_price')} />
          </Field>
          <Field label="Tax %" error={errors.tax_percent?.message}>
            <Input type="number" step="0.01" {...register('tax_percent')} />
          </Field>
          <Field label="Reorder level" error={errors.min_stock?.message}>
            <Input type="number" {...register('min_stock')} />
          </Field>
          {!product && (
            <Field label="Opening stock on hand" error={errors.on_hand?.message}>
              <Input type="number" {...register('on_hand')} />
            </Field>
          )}
        </div>
        <Field label="Description" error={errors.description?.message}>
          <Textarea rows={2} {...register('description')} />
        </Field>
        <label className="inline-flex items-center gap-2 text-sm text-[#F2F2ED]">
          <input type="checkbox" className="accent-[#F2F2ED]" {...register('active')} />
          Active in catalogue
        </label>
        <ErrorNotice error={serverError} />
        <div className="flex justify-end gap-2.5 pt-2">
          <Button variant="ghost" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={isSubmitting}>
            {product ? 'Save changes' : 'Create product'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
