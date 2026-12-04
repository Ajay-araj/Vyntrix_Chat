import { CheckCircle2, MapPin, Navigation, Store } from 'lucide-react'
import type { ShopRecommendation } from '../../api/chat.api'
import { formatPrice } from '../../lib/format'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'

export function ShopCard({
  shop,
  onSendEnquiry,
}: {
  shop: ShopRecommendation
  onSendEnquiry?: (shop: ShopRecommendation) => void
}) {
  return (
    <article className="surface-card flex flex-col justify-between gap-4 rounded-2xl p-4 transition-colors hover:border-[#898989]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#202020] bg-[#202020] text-[#F2F2ED]">
            <Store className="h-5 w-5" />
          </span>
          <div>
            <h3 className="font-display text-sm font-semibold text-[#F2F2ED]">{shop.business_name}</h3>
            <p className="mt-0.5 inline-flex items-center gap-1 text-xs text-[#898989]">
              <MapPin className="h-3.5 w-3.5 text-[#F2F2ED]" />
              {shop.location || 'Location listed with business'}
              {shop.distance_km !== null && shop.distance_km !== undefined && (
                <span className="ml-1 inline-flex items-center gap-0.5 text-[#F2F2ED]">
                  · <Navigation className="h-3 w-3" /> {shop.distance_km.toFixed(1)} km
                </span>
              )}
            </p>
          </div>
        </div>
        <Badge tone={shop.verified_availability ? 'good' : 'warn'}>
          <CheckCircle2 className="h-3 w-3" />
          {shop.verified_availability ? 'Verified stock' : 'Partial stock'}
        </Badge>
      </div>

      <p className="text-xs leading-relaxed text-[#F2F2ED]/90">{shop.explanation}</p>

      {shop.matched_products.length > 0 && (
        <ul className="divide-y divide-[#202020] rounded-xl border border-[#202020] bg-[#000000] px-3">
          {shop.matched_products.map((item) => (
            <li key={item.product_id} className="flex items-center justify-between gap-2 py-2 text-xs">
              <div className="min-w-0">
                <p className="truncate font-medium text-[#F2F2ED]">{item.name}</p>
                <p className="text-[11px] text-[#898989]">
                  {item.sku} · {item.available} {item.unit} available
                </p>
              </div>
              <span className="font-mono-num shrink-0 font-semibold text-[#F2F2ED]">
                {formatPrice(item.unit_price, shop.currency)}
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#202020] pt-3">
        {shop.estimated_total ? (
          <div>
            <span className="text-[11px] text-[#898989]">Estimated total</span>
            <p className="font-mono-num text-sm font-semibold text-[#F2F2ED]">
              {formatPrice(shop.estimated_total, shop.currency)}
            </p>
          </div>
        ) : (
          <span className="text-xs text-[#898989]">Quoted upon enquiry review</span>
        )}
        {onSendEnquiry && (
          <Button variant="primary" size="sm" onClick={() => onSendEnquiry(shop)}>
            Send enquiry
          </Button>
        )}
      </div>
    </article>
  )
}
