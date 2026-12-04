import { apiMutate, apiRequest } from './client'
import type { ShopRecommendation } from './chat.api'
import type { Enquiry, Product, Quote } from './client'

export interface CustomerSearchResult {
  query: string
  interpreted_items: Array<{ requested: string; quantity?: number | null; unit?: string | null }>
  products: Array<
    Product & {
      business_id?: number
      business_name?: string
      location?: string
    }
  >
  shops: ShopRecommendation[]
}

export interface CustomerOrder {
  id: number
  order_number: string
  quotation_id: number
  business_name: string
  status: string
  tracking_step: string
  total: string
  currency: string
  created_at: string
  updated_at: string
  items: Array<{ name: string; quantity: number; unit: string; total: string }>
}

export const customerPortalApi = {
  search: (query: string, location?: string, signal?: AbortSignal) => {
    const params = new URLSearchParams({ q: query })
    if (location) params.set('location', location)
    return apiRequest<CustomerSearchResult>(`/customer/search?${params.toString()}`, { signal })
  },
  nearbyShops: (query?: string, signal?: AbortSignal) => {
    const params = new URLSearchParams()
    if (query) params.set('q', query)
    const qs = params.toString()
    return apiRequest<ShopRecommendation[]>(`/customer/shops${qs ? `?${qs}` : ''}`, { signal })
  },
  submitEnquiry: (payload: { business_id?: number | null; message: string; language?: string }) =>
    apiMutate<Enquiry>('/customer/enquiries', 'POST', payload),
  listEnquiries: (signal?: AbortSignal) => apiRequest<Enquiry[]>('/customer/enquiries', { signal }),
  listQuotations: (signal?: AbortSignal) => apiRequest<Quote[]>('/customer/quotations', { signal }),
  listOrders: (signal?: AbortSignal) => apiRequest<CustomerOrder[]>('/customer/orders', { signal }),
}
