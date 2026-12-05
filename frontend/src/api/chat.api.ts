import { apiMutate, apiRequest } from './client'
import type { Enquiry, Product, Quote } from './client'

export interface ShopRecommendation {
  business_id: number
  business_name: string
  location: string
  distance_km?: number | null
  verified_availability: boolean
  estimated_total?: string | null
  currency?: string
  explanation: string
  matched_products: Array<{
    product_id: number
    name: string
    sku: string
    unit: string
    unit_price: string
    available: number
  }>
}

export type ChatStructuredBlock =
  | { type: 'products'; title?: string; items: Product[] }
  | { type: 'inventory'; title?: string; items: Array<{ name: string; sku: string; available: number; reserved: number; status: string }> }
  | { type: 'shops'; title?: string; shops: ShopRecommendation[] }
  | { type: 'enquiry_summary'; enquiry: Enquiry }
  | { type: 'quotation_preview'; quotation: Quote }
  | { type: 'workflow_status'; title: string; status: string; detail?: string }
  | { type: 'approval_request'; quotation_id: number; quote_number: string; message: string }
  | { type: 'follow_up'; title: string; due_date: string; status: string; customer_name: string }

export interface RagCitation {
  document_id: number
  title: string
  category: string
  chunk_index: number
  score: number
  excerpt: string
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant' | 'system'
  content: string
  created_at: string
  language?: string
  audio_url?: string | null
  citations?: RagCitation[]
  structured?: ChatStructuredBlock[]
  error?: string | null
}

export interface ChatThread {
  id: string
  title: string
  updated_at: string
  language: string
  messages: ChatMessage[]
}

export interface VoiceTranscriptionResult {
  transcript: string
  language: string
  duration_seconds?: number
  confidence?: number | null
}

export interface ChatSendPayload {
  thread_id?: string | null
  message: string
  language?: string
  raw_transcript?: string
  attachment_ids?: string[]
}

export interface ChatSendResponse {
  thread_id: string
  message: ChatMessage
  assistant_message: ChatMessage
}

const recordingExtensions: Record<string, string> = {
  'audio/mp4': 'm4a',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
}

function createChatApi(prefix: '' | '/customer') {
  return {
    listThreads: (signal?: AbortSignal) => apiRequest<ChatThread[]>(`${prefix}/chat/threads`, { signal }),
    getThread: (threadId: string, signal?: AbortSignal) =>
      apiRequest<ChatThread>(`${prefix}/chat/threads/${threadId}`, { signal }),
    createThread: (title?: string) => apiMutate<ChatThread>(`${prefix}/chat/threads`, 'POST', { title }),
    deleteThread: (threadId: string) => apiMutate<void>(`${prefix}/chat/threads/${threadId}`, 'DELETE'),
    sendMessage: (payload: ChatSendPayload, signal: AbortSignal) =>
      apiRequest<ChatSendResponse>(`${prefix}/chat/messages`, {
        method: 'POST', body: JSON.stringify(payload), signal,
      }),
    transcribeVoice: (audioBlob: Blob, language: string, signal?: AbortSignal) => {
      const format = audioBlob.type.split(';', 1)[0]
      const extension = recordingExtensions[format] ?? 'webm'
      const form = new FormData()
      form.append('audio', audioBlob, `voice-enquiry.${extension}`)
      form.append('language', language)
      return apiRequest<VoiceTranscriptionResult>(`${prefix}/voice/transcribe`, { method: 'POST', body: form, signal })
    },
    synthesizeVoice: (text: string, language: string, signal: AbortSignal) =>
      apiRequest<{ audio_url: string }>(`${prefix}/voice/synthesize`, {
        method: 'POST', body: JSON.stringify({ text, language }), signal,
      }),
  }
}

export const chatApi = createChatApi('')
export const customerChatApi = createChatApi('/customer')
