import { apiMutate, apiRequest } from './client'
import type { EmbeddingStatus, Product } from './client'

export interface ProductFilters {
  search?: string
  category?: string
  low?: boolean
  active?: boolean
  limit?: number
  offset?: number
}

export interface ProductPayload {
  sku: string
  name: string
  category: string
  description: string
  unit: string
  unit_price: number | string
  cost_price?: number | string | null
  tax_percent: number | string
  min_stock: number
  active: boolean
  on_hand?: number
}

export const productsApi = {
  list: (filters: ProductFilters = {}, signal?: AbortSignal) => {
    const params = new URLSearchParams()
    if (filters.search?.trim()) params.set('search', filters.search.trim())
    if (filters.category) params.set('category', filters.category)
    if (filters.low) params.set('low', 'true')
    if (filters.active !== undefined) params.set('active', String(filters.active))
    if (filters.limit !== undefined) params.set('limit', String(filters.limit))
    if (filters.offset !== undefined) params.set('offset', String(filters.offset))
    const qs = params.toString()
    return apiRequest<Product[]>(`/products${qs ? `?${qs}` : ''}`, { signal })
  },
  get: (id: number | string, signal?: AbortSignal) => apiRequest<Product>(`/products/${id}`, { signal }),
  categories: (signal?: AbortSignal) => apiRequest<string[]>('/products/categories', { signal }),
  create: (payload: ProductPayload) => apiMutate<Product>('/products', 'POST', payload),
  update: (id: number | string, payload: ProductPayload) => apiMutate<Product>(`/products/${id}`, 'PUT', payload),
  remove: (id: number | string) => apiMutate<void>(`/products/${id}`, 'DELETE'),
  uploadImage: (id: number | string, file: File) => {
    const form = new FormData()
    form.append('image', file)
    return apiMutate<{ image_url: string }>(`/products/${id}/image`, 'POST', form)
  },
  addAlias: (productId: number | string, text: string) =>
    apiMutate(`/products/${productId}/aliases`, 'POST', { text }),
  removeAlias: (productId: number | string, aliasId: number | string) =>
    apiMutate(`/products/${productId}/aliases/${aliasId}`, 'DELETE'),
  embeddingsStatus: (signal?: AbortSignal) => apiRequest<EmbeddingStatus>('/products/embeddings', { signal }),
  rebuildEmbeddings: () => apiMutate<EmbeddingStatus>('/products/embeddings/rebuild', 'POST'),
}
