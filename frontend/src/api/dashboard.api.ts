import { apiRequest } from './client'
import type { AuditEvent, DashboardData } from './client'

export const dashboardApi = {
  get: (signal?: AbortSignal) => apiRequest<DashboardData>('/dashboard', { signal }),
  audit: (action = '', limit = 200, signal?: AbortSignal) => {
    const params = new URLSearchParams({ limit: String(limit) })
    if (action) params.set('action', action)
    return apiRequest<AuditEvent[]>(`/audit?${params.toString()}`, { signal })
  },
  auditActions: (signal?: AbortSignal) => apiRequest<string[]>('/audit/actions', { signal }),
}
