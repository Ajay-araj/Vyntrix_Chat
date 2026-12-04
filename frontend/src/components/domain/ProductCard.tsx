import { ArrowUpRight, Package } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { Product } from '../../api/client'
import { formatPrice } from '../../lib/format'
import { StatusPill } from '../ui/Badge'

export function ProductCard({
  product,
  currency,
  to,
  businessName,
  onSelect,
}: {
  product: Product
  currency?: string
  to?: string
  businessName?: string
  onSelect?: () => void
}) {
  const stockStatus = !product.active
    ? 'INACTIVE'
    : product.available === 0
      ? 'OUT_OF_STOCK'
      : product.available <= product.min_stock
        ? 'LOW_STOCK'
        : 'AVAILABLE'

  const content = (
    <div className="surface-card group flex h-full flex-col justify-between gap-4 rounded-2xl p-4 transition-colors duration-150 hover:border-[#898989]">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          {product.image_url ? (
            <img
              src={product.image_url}
              alt={product.name}
              className="h-12 w-12 shrink-0 rounded-xl border border-[#202020] object-cover"
            />
          ) : (
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#202020] bg-[#202020] text-[#F2F2ED]">
              <Package className="h-5 w-5" />
            </div>
          )}
          <div className="min-w-0">
            <h3 className="truncate font-display text-sm font-semibold text-[#F2F2ED]">
              {product.name}
            </h3>
            <p className="mt-0.5 text-xs text-[#898989]">
              {product.sku} · {product.category}
            </p>
            {businessName && <p className="mt-0.5 text-[11px] text-[#F2F2ED]/80">{businessName}</p>}
          </div>
        </div>
        <StatusPill value={stockStatus} />
      </div>

      <p className="line-clamp-2 text-xs leading-relaxed text-[#898989]">{product.description}</p>

      <div className="flex items-end justify-between border-t border-[#202020] pt-3">
        <div>
          <p className="text-[11px] uppercase tracking-wider text-[#898989]">Unit price</p>
          <p className="font-mono-num text-sm font-semibold text-[#F2F2ED]">
            {formatPrice(product.unit_price, currency)} <span className="text-xs font-normal text-[#898989]">/ {product.unit}</span>
          </p>
        </div>
        <div className="text-right">
          <p className="text-[11px] uppercase tracking-wider text-[#898989]">Available</p>
          <p className="inline-flex items-center gap-1 font-mono-num text-sm font-semibold text-[#F2F2ED]">
            {product.available} {product.unit}
            {(to || onSelect) && <ArrowUpRight className="h-3.5 w-3.5 text-[#F2F2ED]" />}
          </p>
        </div>
      </div>
    </div>
  )

  if (to) {
    return (
      <Link to={to} className="block h-full">
        {content}
      </Link>
    )
  }

  if (onSelect) {
    return (
      <button type="button" onClick={onSelect} className="block h-full w-full text-left">
        {content}
      </button>
    )
  }

  return content
}
