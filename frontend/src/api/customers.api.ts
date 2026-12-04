import { apiMutate, apiRequest } from './client'
import type { Customer } from './client'

export interface CustomerPayload {
  name: string
  email?: string | null
  phone?: string | null
  address?: string | null
}

export const customersApi = {
  list: (search = '', active?: boolean, signal?: AbortSignal) => {
    const params = new URLSearchParams()
    if (search.trim()) params.set('search', search.trim())
    if (active !== undefined) params.set('active', String(active))
    const qs = params.toString()
    return apiRequest<Customer[]>(`/customers${qs ? `?${qs}` : ''}`, { signal })
  },
  get: (id: number | string, signal?: AbortSignal) => apiRequest<Customer>(`/customers/${id}`, { signal }),
  create: (payload: CustomerPayload) => apiMutate<Customer>('/customers', 'POST', payload),
  update: (id: number | string, payload: CustomerPayload) =>
    apiMutate<Customer>(`/customers/${id}`, 'PUT', payload),
  deactivate: (id: number | string) => apiMutate<Customer>(`/customers/${id}`, 'DELETE'),
}
