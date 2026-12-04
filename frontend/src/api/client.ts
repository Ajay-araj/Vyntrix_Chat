import type { components } from '../api-schema'

export type Business = components['schemas']['BusinessView'] & {
  gst_number?: string | null
  tax_enabled?: boolean
  default_tax_percent?: string | number | null
  voice_enabled?: boolean
  supported_languages?: string[]
}

export type UserRole = 'owner' | 'staff' | 'customer'

export type Account = Omit<components['schemas']['AccountView'], 'role'> & {
  role: UserRole
  phone?: string | null
  permissions?: string[]
}

export type Customer = components['schemas']['CustomerView']
export type EmbeddingStatus = components['schemas']['EmbeddingStatus']
export type ProductRef = components['schemas']['ProductRef']
export type Product = components['schemas']['ProductView'] & {
  image_url?: string | null
}
export type StockEvent = components['schemas']['InventoryEvent']
export type EnquiryItem = components['schemas']['EnquiryItemView']
export type Enquiry = components['schemas']['EnquiryView']
export type Quote = components['schemas']['QuoteView'] & {
  customer_acceptance_status?: 'PENDING' | 'ACCEPTED' | 'CHANGES_REQUESTED' | 'REJECTED'
  payment_status?: PaymentStatus
}
export type FollowUp = components['schemas']['FollowUpView']
export type AuditEvent = components['schemas']['AuditView']
export type DashboardData = components['schemas']['DashboardView']

export type PaymentStatus =
  | 'NOT_INITIATED'
  | 'PENDING'
  | 'INITIATED'
  | 'VERIFICATION_PENDING'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'CANCELLED'
  | 'REFUNDED'

const RAW_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ?? ''
const API_BASE = RAW_BASE.replace(/\/+$/, '')

export function buildApiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`
  return `${API_BASE}/api/v1${normalized}`
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly details: unknown,
    readonly status?: number,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers)
  const isFormData = typeof FormData !== 'undefined' && init?.body instanceof FormData
  if (init?.body && !isFormData && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  let response: Response
  try {
    response = await fetch(buildApiUrl(path), {
      credentials: 'include',
      ...init,
      headers,
    })
  } catch (error) {
    if (init?.signal?.aborted) throw error
    throw new ApiError(
      'Unable to reach the VYNTRIX server. Check your connection and retry.',
      'network',
      null,
    )
  }

  if (!response.ok) {
    const data = await response.json().catch(() => null)
    const code = data?.error?.code ?? (response.status === 404 ? 'endpoint_not_available' : 'request_failed')
    if (response.status === 401 && path !== '/auth/me' && code === 'authentication_required') {
      window.dispatchEvent(new Event('vyntrix:session-expired'))
    }
    throw new ApiError(
      data?.error?.message ??
        (response.status === 404
          ? 'This backend endpoint is not yet enabled on the connected server.'
          : 'The request could not be completed. Try again.'),
      code,
      data?.error?.details ?? null,
      response.status,
    )
  }

  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

export function apiMutate<T>(
  path: string,
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  body?: unknown,
  headers?: HeadersInit,
): Promise<T> {
  const serialized =
    body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body)
  return apiRequest<T>(path, { method, body: serialized, headers })
}

export async function apiFetchBlob(path: string): Promise<Blob> {
  let response: Response
  try {
    response = await fetch(buildApiUrl(path), { credentials: 'include' })
  } catch {
    throw new ApiError('Unable to reach the VYNTRIX server while downloading file.', 'network', null)
  }
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new ApiError(
      data?.error?.message ?? 'Could not download the requested document.',
      data?.error?.code ?? 'download_failed',
      data?.error?.details ?? null,
      response.status,
    )
  }
  return response.blob()
}
