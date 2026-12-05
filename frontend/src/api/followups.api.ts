import { apiMutate, apiRequest } from './client'
import type { FollowUp } from './client'

export interface FollowUpCreatePayload {
  customer_id: number
  title: string
  due_date: string
  notes: string
}

export interface FollowUpUpdatePayload {
  status: FollowUp['status']
  notes: string
  due_date?: string
}

export const followupsApi = {
  list: (signal?: AbortSignal) => apiRequest<FollowUp[]>('/follow-ups', { signal }),
  get: (id: string, signal?: AbortSignal) => apiRequest<FollowUp>(`/follow-ups/${id}`, { signal }),
  create: (payload: FollowUpCreatePayload) => apiMutate<FollowUp>('/follow-ups', 'POST', payload),
  update: (id: number | string, payload: FollowUpUpdatePayload) =>
    apiMutate<FollowUp>(`/follow-ups/${id}`, 'PATCH', payload),
  preview: (id: number | string, signal?: AbortSignal) =>
    apiRequest<{ simulated: true; message: string }>(`/follow-ups/${id}/preview`, { signal }),
}
