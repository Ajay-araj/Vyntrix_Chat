import { apiMutate, apiRequest } from './client'
import type { Product, StockEvent } from './client'

export const inventoryApi = {
  stockHistory: (productId: number | string, signal?: AbortSignal) =>
    apiRequest<StockEvent[]>(`/products/${productId}/stock-history`, { signal }),
  adjustStock: (productId: number | string, payload: { on_hand: number; note: string }) =>
    apiMutate<Product>(`/products/${productId}/stock`, 'PATCH', payload),
}
