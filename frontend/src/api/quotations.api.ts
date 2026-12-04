import { apiFetchBlob, apiMutate, apiRequest } from './client'
import type { Quote } from './client'

export interface QuoteUpdatePayload {
  version: number
  discount_percent: string | number
  items: Array<{ product_id: number; quantity: number }>
}

export const quotationsApi = {
  list: (signal?: AbortSignal) => apiRequest<Quote[]>('/quotations', { signal }),
  get: (id: number | string, signal?: AbortSignal) => apiRequest<Quote>(`/quotations/${id}`, { signal }),
  update: (id: number | string, payload: QuoteUpdatePayload) =>
    apiMutate<Quote>(`/quotations/${id}`, 'PUT', payload),
  approve: (id: number | string, version: number, idempotencyKey: string) =>
    apiMutate<Quote>(`/quotations/${id}/approve`, 'POST', { version }, { 'Idempotency-Key': idempotencyKey }),
  reject: (id: number | string, version: number) =>
    apiMutate<Quote>(`/quotations/${id}/reject`, 'POST', { version }),
  acceptAsCustomer: (id: number | string, version: number) =>
    apiMutate<Quote>(`/quotations/${id}/accept`, 'POST', { version }),
  requestChangesAsCustomer: (id: number | string, note: string) =>
    apiMutate<Quote>(`/quotations/${id}/request-changes`, 'POST', { note }),
  downloadPdf: (id: number | string, options?: { version: number; preview?: 'draft' | 'rejected' }) => {
    const query = options
      ? `?version=${options.version}${options.preview ? `&preview=${options.preview}` : ''}`
      : ''
    return apiFetchBlob(`/quotations/${id}/pdf${query}`)
  },
}
