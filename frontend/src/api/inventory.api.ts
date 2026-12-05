import { apiMutate, apiRequest } from './client'
import type { Product, StockEvent } from './client'

interface InventorySummary {
  total_products: number
  active_products: number
  reserved_products: number
  low_stock_products: number
  out_of_stock_products: number
}

export const inventoryApi = {
  summary: (signal?: AbortSignal) => apiRequest<InventorySummary>('/inventory/summary', { signal }),
  stockHistory: (productId: number | string, signal?: AbortSignal) =>
    apiRequest<StockEvent[]>(`/products/${productId}/stock-history`, { signal }),
  adjustStock: (productId: number | string, payload: { on_hand: number; note: string }) =>
    apiMutate<Product>(`/products/${productId}/stock`, 'PATCH', payload),
}
