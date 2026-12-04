import { apiMutate, apiRequest } from './client'
import type { Account, Business } from './client'

export interface BusinessUpdatePayload {
  name: string
  business_type?: string | null
  location: string
  email?: string | null
  phone?: string | null
  address?: string | null
  max_discount_percent: number | string
  quote_validity_days: number
  follow_up_days: number
  preferred_language: string
  gst_number?: string | null
  tax_enabled?: boolean
}

export interface StaffCreatePayload {
  name: string
  email: string
  password: string
}

export interface HealthStatus {
  status?: string
  database?: string
  ai_provider?: string
  voice_provider?: string
}

export const settingsApi = {
  getBusiness: (signal?: AbortSignal) => apiRequest<Business>('/business', { signal }),
  updateBusiness: (payload: BusinessUpdatePayload) => apiMutate<Business>('/business', 'PUT', payload),
  listStaff: (signal?: AbortSignal) => apiRequest<Account[]>('/business/staff', { signal }),
  createStaff: (payload: StaffCreatePayload) => apiMutate<Account>('/business/staff', 'POST', payload),
  health: (signal?: AbortSignal) => apiRequest<HealthStatus>('/health', { signal }),
}
