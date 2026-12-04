import { apiMutate, apiRequest } from './client'
import type { Enquiry, Quote } from './client'

export interface EnquiryCreatePayload {
  customer_id?: number | null
  customer_name?: string | null
  contact?: string | null
  message: string
}

export const enquiriesApi = {
  list: (signal?: AbortSignal) => apiRequest<Enquiry[]>('/enquiries', { signal }),
  get: (id: number | string, signal?: AbortSignal) => apiRequest<Enquiry>(`/enquiries/${id}`, { signal }),
  create: (payload: EnquiryCreatePayload) => apiMutate<Enquiry>('/enquiries', 'POST', payload),
  process: (id: number | string, message?: string) =>
    apiMutate<Enquiry>(`/enquiries/${id}/process`, 'POST', message ? { message } : undefined),
  addManualItem: (id: number | string, payload: { product_id: number; quantity: number }) =>
    apiMutate(`/enquiries/${id}/items`, 'POST', payload),
  resolveItem: (
    enquiryId: number | string,
    itemId: number | string,
    payload: { product_id: number; quantity: number; remember_alias: boolean },
  ) => apiMutate(`/enquiries/${enquiryId}/items/${itemId}`, 'PATCH', payload),
  removeItem: (enquiryId: number | string, itemId: number | string) =>
    apiMutate(`/enquiries/${enquiryId}/items/${itemId}`, 'DELETE'),
  draftQuotation: (enquiryId: number | string) =>
    apiMutate<Quote>(`/enquiries/${enquiryId}/quotation`, 'POST'),
}
