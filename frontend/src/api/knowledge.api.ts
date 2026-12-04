import { apiMutate, apiRequest } from './client'

export type KnowledgeCategory = 'policy' | 'manual' | 'catalogue_spec' | 'faq' | 'general'

export interface KnowledgeDocument {
  id: number
  title: string
  category: KnowledgeCategory | string
  filename: string
  mime_type: string
  file_size: number
  status: 'PENDING' | 'INDEXED' | 'FAILED'
  chunk_count: number
  error_message?: string | null
  active: boolean
  created_at: string
  updated_at: string
}

export interface KnowledgeSearchHit {
  document_id: number
  title: string
  category: string
  chunk_index: number
  score: number
  content: string
  excerpt: string
}

export const knowledgeApi = {
  listDocuments: (category = '', signal?: AbortSignal) => {
    const query = category ? `?category=${encodeURIComponent(category)}` : ''
    return apiRequest<KnowledgeDocument[]>(`/knowledge/documents${query}`, { signal })
  },
  uploadDocument: (payload: { file: File; title?: string; category?: KnowledgeCategory }) => {
    const form = new FormData()
    form.append('file', payload.file)
    if (payload.title?.trim()) form.append('title', payload.title.trim())
    form.append('category', payload.category ?? 'general')
    return apiMutate<KnowledgeDocument>('/knowledge/documents', 'POST', form)
  },
  reindexDocument: (documentId: number) =>
    apiMutate<KnowledgeDocument>(`/knowledge/documents/${documentId}/reindex`, 'POST'),
  deleteDocument: (documentId: number) =>
    apiMutate<KnowledgeDocument>(`/knowledge/documents/${documentId}`, 'DELETE'),
  search: (query: string, category?: string, topK = 5) =>
    apiMutate<{ results: KnowledgeSearchHit[] }>('/knowledge/search', 'POST', {
      query,
      category: category || null,
      top_k: topK,
    }),
}
