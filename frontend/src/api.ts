import { useCallback, useEffect, useState } from 'react'

import type { components } from './api-schema'

export type Business = Omit<components['schemas']['BusinessView'], 'analysis_provider'> & {
  analysis_provider: 'gemini' | 'openai' | 'ollama' | 'mock' | 'unavailable'
  voice_provider?: 'sarvam' | 'unavailable'
}
export type Account = components['schemas']['AccountView']
export type Customer = components['schemas']['CustomerView']
export type EmbeddingStatus = components['schemas']['EmbeddingStatus']
export type ProductRef = components['schemas']['ProductRef']
export type Product = components['schemas']['ProductView']
export type StockEvent = components['schemas']['InventoryEvent']
export type EnquiryItem = components['schemas']['EnquiryItemView']
export type Enquiry = Omit<components['schemas']['EnquiryView'], 'analysis_source'> & {
  analysis_source: 'gemini' | 'openai' | 'ollama' | 'mock' | null
}
export type Quote = components['schemas']['QuoteView']
export type FollowUp = components['schemas']['FollowUpView']
export type AuditEvent = components['schemas']['AuditView']
export type DashboardData = components['schemas']['DashboardView']

export type VoiceLanguage = {
  code: string
  short_code: string
  name: string
  native_name: string
  stt_model: string
  tts_model: string
  default_speaker: string
}

export type VoiceLanguagesResponse = {
  voice_provider: 'sarvam' | 'unavailable'
  languages: VoiceLanguage[]
}

export type SttResponse = {
  transcript: string
  language_code: string
  language_probability?: number | null
  model: string
  mode: string
  request_id?: string | null
}

export type TtsResponse = {
  audio_base64: string
  mime_type: string
  model: string
  speaker: string
  language_code: string
  request_id?: string | null
}

export type AgentProductCard = {
  product_id: number
  sku: string
  name: string
  category: string
  unit: string
  unit_price: string
  tax_percent: string
  on_hand: number
  reserved: intLike
  available: number
  active: boolean
  confidence?: number | null
  method?: string | null
  reason?: string | null
}

type intLike = number

export type AgentToolTrace = {
  name: string
  args: Record<string, unknown>
  summary: string
}

export type AgentEnquirySummary = {
  id: number
  reference: string
  state: string
  language: string
  customer_name: string
}

export type AgentQuotationSummary = {
  id: number
  number: string
  status: string
  version: number
  currency: string
  total: string
}

export type RagCitation = {
  document_id: number
  title: string
  category: string
  chunk_index: number
  score: number
  excerpt: string
}

export type AgentChatResponse = {
  conversation_id?: number | null
  reply: string
  intent: string
  language_code: string
  provider: 'gemini' | 'mock'
  matched_products: AgentProductCard[]
  citations?: RagCitation[]
  tool_calls: AgentToolTrace[]
  enquiry?: AgentEnquirySummary | null
  quotation?: AgentQuotationSummary | null
  audio_base64?: string | null
  audio_mime_type?: string | null
  tts_model?: string | null
  tts_speaker?: string | null
  tts_error?: string | null
}

export class ApiError extends Error {
  constructor(message: string, readonly code: string, readonly details: unknown) {
    super(message)
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers)
  if (init?.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json')
  let response
  try {
    response = await fetch('/api/v1' + path, { ...init, headers })
  } catch (error) {
    if (init?.signal?.aborted) throw error
    throw new ApiError('The workspace could not reach the server. Check the connection and retry.', 'network', null)
  }
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    if (response.status === 401 && path !== '/auth/me' && data?.error?.code === 'authentication_required') {
      window.dispatchEvent(new Event('vyntrix:session-expired'))
    }
    throw new ApiError(data?.error?.message ?? 'The request could not be completed. Try again.',
      data?.error?.code ?? 'request_failed', data?.error?.details)
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

export function mutate<T>(path: string, method: string, body?: unknown, headers?: HeadersInit) {
  return api<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body), headers })
}

export function uploadForm<T>(path: string, body: FormData) {
  return api<T>(path, { method: 'POST', body })
}

export function useQuery<T>(path: string | null) {
  const [state, setState] = useState<{ path: string | null; data?: T; error?: Error; pending?: boolean }>({ path: null })
  const [iteration, setIteration] = useState(0)
  const reload = useCallback(() => setIteration((count) => count + 1), [])
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    setState((previous) => ({ path, data: previous.path === path ? previous.data : undefined, pending: true }))
    api<T>(path, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setState({ path, data }) })
      .catch((error: Error) => {
        if (!controller.signal.aborted) setState((previous) => ({ path, data: previous.data, error }))
      })
    return () => controller.abort()
  }, [path, iteration])
  const current = path === state.path ? state : { path, pending: Boolean(path) }
  return { ...current, reload }
}

const decimalFormat = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const currencyFormats = new Map<string, Intl.NumberFormat>()
const shortDate = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
const fullDate = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata',
})
export function price(value: string | number, currency?: string) {
  if (!currency) return decimalFormat.format(Number(value))
  let formatter = currencyFormats.get(currency)
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-IN', { style: 'currency', currency })
    currencyFormats.set(currency, formatter)
  }
  return formatter.format(Number(value))
}
export const dateLabel = (value: string) => shortDate.format(new Date(value))
export const timeLabel = (value: string) => fullDate.format(new Date(value))
export const label = (value: string) => value.toLowerCase().replaceAll('_', ' ').replace(/^\w/, (letter) => letter.toUpperCase())
export const languageName = (value: string) => ({
  en: 'English',
  'en-IN': 'English',
  hi: 'Hindi',
  'hi-IN': 'Hindi',
  kn: 'Kannada',
  'kn-IN': 'Kannada',
  ml: 'Malayalam',
  'ml-IN': 'Malayalam',
  ta: 'Tamil',
  'ta-IN': 'Tamil',
  mixed: 'Mixed language',
})[value] ?? 'Language pending'

