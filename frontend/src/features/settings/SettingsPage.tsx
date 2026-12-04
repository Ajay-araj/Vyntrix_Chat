import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { BookOpen, Cpu, Mic, RefreshCw, Sparkles, Store, Trash2, Upload, UsersRound } from 'lucide-react'
import type { Business } from '../../api/client'
import { knowledgeApi } from '../../api/knowledge.api'
import type { KnowledgeCategory } from '../../api/knowledge.api'
import { productsApi } from '../../api/products.api'
import { settingsApi } from '../../api/settings.api'
import { useToast } from '../../hooks/useToast'
import { Badge, StatusPill } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card, CardBody, CardHeader } from '../../components/ui/Card'
import { Field, Input, Select } from '../../components/ui/Input'
import { PageHeader } from '../../components/ui/PageHeader'
import { EmptyState, ErrorNotice, LoadingState } from '../../components/ui/States'
import { formatDateTime } from '../../lib/format'

const providerLabels: Record<Business['analysis_provider'], string> = {
  gemini: 'Gemini AI',
  groq: 'Groq AI',
  mock: 'Development mock',
  openai: 'OpenAI structured extraction',
  ollama: 'Local Ollama model',
  unavailable: 'Unavailable',
}

export function SettingsPage({
  business,
  error,
  reload,
  owner,
}: {
  business?: Business
  error?: unknown
  reload: () => void
  owner: boolean
}) {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Business Settings"
        description="Configure your business profile, tax & discount rules, AI/voice integration status, and staff access."
      />

      <ErrorNotice error={error} retry={reload} />
      {!business && !error && <LoadingState text="Loading business settings…" />}

      {business && (
        <div className="grid gap-6">
          <BusinessProfileCard business={business} owner={owner} reload={reload} />
          <IntegrationStatusCard business={business} />
          <KnowledgeBaseCard owner={owner} />
          {owner && <CatalogueIndexCard />}
          {owner && !business.is_demo && <StaffAccountsCard />}
        </div>
      )}
    </div>
  )
}

function BusinessProfileCard({
  business,
  owner,
  reload,
}: {
  business: Business
  owner: boolean
  reload: () => void
}) {
  const { push } = useToast()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = Object.fromEntries(new FormData(e.currentTarget))
    setBusy(true)
    setError(undefined)
    try {
      await settingsApi.updateBusiness({
        name: String(data.name),
        business_type: String(data.business_type || '') || null,
        location: String(data.location || ''),
        email: String(data.email || '') || null,
        phone: String(data.phone || '') || null,
        address: String(data.address || '') || null,
        max_discount_percent: Number(data.max_discount_percent),
        quote_validity_days: Number(data.quote_validity_days),
        follow_up_days: Number(data.follow_up_days),
        preferred_language: String(data.preferred_language),
        gst_number: String(data.gst_number || '') || null,
      })
      reload()
      push({ variant: 'success', title: 'Business settings saved' })
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader
        title="Business Profile & Policies"
        description={`${business.name} · Currency ${business.currency}`}
        icon={<Store className="h-4 w-4" />}
        action={business.is_demo ? <Badge tone="accent">Demo Tenant</Badge> : undefined}
      />
      <CardBody className="space-y-5">
        <div className="grid gap-4 rounded-xl border border-white/8 bg-[#000000] p-4 sm:grid-cols-4">
          <div>
            <p className="text-xs text-[#898989]">Owner</p>
            <p className="mt-1 text-sm font-medium text-[#F2F2ED]">{business.owner}</p>
          </div>
          <div>
            <p className="text-xs text-[#898989]">Currency</p>
            <p className="font-mono-num mt-1 text-sm font-medium text-[#F2F2ED]">{business.currency}</p>
          </div>
          <div>
            <p className="text-xs text-[#898989]">AI Provider</p>
            <p className="mt-1 text-sm font-medium text-[#F2F2ED]">{providerLabels[business.analysis_provider]}</p>
          </div>
          <div>
            <p className="text-xs text-[#898989]">Tax & GST</p>
            <p className="font-mono-num mt-1 text-sm font-medium text-[#F2F2ED]">
              {business.gst_number || 'Per-item tax %'}
            </p>
          </div>
        </div>

        {owner ? (
          <form onSubmit={submit} className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Business name">
                <Input name="name" required maxLength={160} defaultValue={business.name} />
              </Field>
              <Field label="Business type">
                <Input name="business_type" maxLength={80} defaultValue={business.business_type ?? ''} />
              </Field>
              <Field label="Location">
                <Input name="location" maxLength={160} defaultValue={business.location} />
              </Field>
              <Field label="Email">
                <Input name="email" type="email" maxLength={254} defaultValue={business.email ?? ''} />
              </Field>
              <Field label="Phone">
                <Input name="phone" type="tel" maxLength={40} defaultValue={business.phone ?? ''} />
              </Field>
              <Field label="GSTIN" hint="Optional">
                <Input name="gst_number" maxLength={20} defaultValue={business.gst_number ?? ''} placeholder="29ABCDE1234F1Z5" />
              </Field>
              <Field label="Max discount %">
                <Input
                  name="max_discount_percent"
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  required
                  defaultValue={business.max_discount_percent}
                />
              </Field>
              <Field label="Quotation validity (days)">
                <Input
                  name="quote_validity_days"
                  type="number"
                  min={1}
                  max={365}
                  required
                  defaultValue={business.quote_validity_days}
                />
              </Field>
              <Field label="Follow-up interval (days)">
                <Input
                  name="follow_up_days"
                  type="number"
                  min={1}
                  max={365}
                  required
                  defaultValue={business.follow_up_days}
                />
              </Field>
              <Field label="Preferred language">
                <Input name="preferred_language" maxLength={24} required defaultValue={business.preferred_language} />
              </Field>
              <div className="sm:col-span-2">
                <Field label="Street address">
                  <Input name="address" maxLength={320} defaultValue={business.address ?? ''} />
                </Field>
              </div>
            </div>
            <ErrorNotice error={error} />
            <div className="flex justify-end">
              <Button type="submit" variant="primary" loading={busy}>
                Save business settings
              </Button>
            </div>
          </form>
        ) : (
          <p className="text-xs text-[#898989]">
            Only the business owner can modify company profile, tax settings, and staff permissions.
          </p>
        )}
      </CardBody>
    </Card>
  )
}

function IntegrationStatusCard({ business }: { business: Business }) {
  const healthQuery = useQuery({
    queryKey: ['system-health'],
    queryFn: ({ signal }) => settingsApi.health(signal),
    retry: false,
  })

  return (
    <Card>
      <CardHeader
        title="AI & Voice Configuration Status"
        description="Read-only server integration status (API credentials stay strictly server-side)"
        icon={<Cpu className="h-4 w-4" />}
      />
      <CardBody className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-white/8 bg-[#000000] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-[#898989]">Structured AI Engine</span>
            <Sparkles className="h-4 w-4 text-[#F2F2ED]" />
          </div>
          <p className="mt-2 text-sm font-semibold text-[#F2F2ED]">{providerLabels[business.analysis_provider]}</p>
        </div>

        <div className="rounded-xl border border-white/8 bg-[#000000] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-[#898989]">Sarvam Voice Pipeline</span>
            <Mic className="h-4 w-4 text-[#F2F2ED]" />
          </div>
          <p className="mt-2 text-sm font-semibold text-[#F2F2ED]">
            {healthQuery.data?.voice_provider ?? (business.voice_enabled ? 'Configured' : 'Awaiting backend voice route')}
          </p>
        </div>

        <div className="rounded-xl border border-white/8 bg-[#000000] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-[#898989]">Database Health</span>
            <Badge tone={healthQuery.isError ? 'warn' : 'good'}>
              {healthQuery.isError ? 'Check API' : healthQuery.data?.database ?? 'Connected'}
            </Badge>
          </div>
          <p className="mt-2 text-xs text-[#898989]">
            Preferred language: <span className="text-[#F2F2ED]">{business.preferred_language}</span>
          </p>
        </div>
      </CardBody>
    </Card>
  )
}

const KNOWLEDGE_CATEGORIES: Array<{ value: KnowledgeCategory; label: string }> = [
  { value: 'policy', label: 'Policy' },
  { value: 'manual', label: 'Manual' },
  { value: 'catalogue_spec', label: 'Catalogue spec' },
  { value: 'faq', label: 'FAQ' },
  { value: 'general', label: 'General' },
]

function KnowledgeBaseCard({ owner }: { owner: boolean }) {
  const queryClient = useQueryClient()
  const { push } = useToast()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState<KnowledgeCategory>('policy')
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  const [busyDocId, setBusyDocId] = useState<number | null>(null)
  const [actionError, setActionError] = useState<unknown>()

  const docsQuery = useQuery({
    queryKey: ['knowledge-documents'],
    queryFn: ({ signal }) => knowledgeApi.listDocuments('', signal),
  })

  async function handleUpload(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!selectedFile || uploading) return
    setUploading(true)
    setActionError(undefined)
    try {
      const doc = await knowledgeApi.uploadDocument({
        file: selectedFile,
        title: title.trim() || selectedFile.name,
        category,
      })
      setTitle('')
      setSelectedFile(null)
      if (fileInputRef.current) fileInputRef.current.value = ''
      await queryClient.invalidateQueries({ queryKey: ['knowledge-documents'] })
      push({ variant: 'success', title: `Indexed "${doc.title}" (${doc.chunk_count} chunks)` })
    } catch (err) {
      setActionError(err)
    } finally {
      setUploading(false)
    }
  }

  async function handleReindex(docId: number) {
    setBusyDocId(docId)
    setActionError(undefined)
    try {
      const doc = await knowledgeApi.reindexDocument(docId)
      await queryClient.invalidateQueries({ queryKey: ['knowledge-documents'] })
      push({ variant: 'success', title: `Re-indexed "${doc.title}"` })
    } catch (err) {
      setActionError(err)
    } finally {
      setBusyDocId(null)
    }
  }

  async function handleDelete(docId: number, docTitle: string) {
    setBusyDocId(docId)
    setActionError(undefined)
    try {
      await knowledgeApi.deleteDocument(docId)
      await queryClient.invalidateQueries({ queryKey: ['knowledge-documents'] })
      push({ variant: 'info', title: `Removed "${docTitle}"` })
    } catch (err) {
      setActionError(err)
    } finally {
      setBusyDocId(null)
    }
  }

  return (
    <Card>
      <CardHeader
        title="Business Knowledge Base (RAG)"
        description="Upload shop policies, delivery terms, product manuals, and FAQs (PDF, TXT, MD, CSV up to 10 MB) for grounded AI citations."
        icon={<BookOpen className="h-4 w-4" />}
      />
      <CardBody className="space-y-5">
        {owner && (
          <form onSubmit={handleUpload} className="grid gap-4 rounded-xl border border-white/10 bg-[#000000] p-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Document title" hint="Optional">
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={160}
                  placeholder="e.g. Delivery & Bulk Pricing Policy"
                />
              </Field>
              <Field label="Category">
                <Select value={category} onChange={(e) => setCategory(e.target.value as KnowledgeCategory)}>
                  {KNOWLEDGE_CATEGORIES.map((item) => (
                    <option key={item.value} value={item.value} className="bg-[#000000]">
                      {item.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Document file" hint="PDF, TXT, MD, CSV">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.txt,.md,.csv"
                  required
                  onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                  className="block w-full rounded-xl border border-[#202020] bg-[#050505] px-3 py-2 text-xs text-[#F2F2ED] file:mr-3 file:rounded-lg file:border-0 file:bg-[#202020] file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-[#F2F2ED] hover:file:bg-[#303030]"
                />
              </Field>
            </div>
            <div className="flex justify-end">
              <Button
                type="submit"
                variant="primary"
                size="sm"
                loading={uploading}
                disabled={!selectedFile}
                icon={<Upload className="h-3.5 w-3.5" />}
              >
                Upload & index document
              </Button>
            </div>
          </form>
        )}

        <ErrorNotice error={docsQuery.error ?? actionError} retry={() => docsQuery.refetch()} />
        {docsQuery.isLoading && !docsQuery.data && <LoadingState text="Loading knowledge documents…" />}

        {docsQuery.data && docsQuery.data.length === 0 && (
          <EmptyState
            title="No knowledge documents uploaded"
            description="Upload business policies, warranty terms, or manuals so the AI assistant can cite verified shop rules."
          />
        )}

        {docsQuery.data && docsQuery.data.length > 0 && (
          <ul className="divide-y divide-white/6 rounded-xl border border-white/8 bg-[#000000] px-4">
            {docsQuery.data.map((doc) => (
              <li key={doc.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate font-medium text-[#F2F2ED]">{doc.title}</p>
                    <Badge tone="neutral">{doc.category}</Badge>
                    <StatusPill value={doc.status} />
                  </div>
                  <p className="mt-1 text-xs text-[#898989]">
                    {doc.filename} · {doc.chunk_count} chunk(s) · {(doc.file_size / 1024).toFixed(1)} KB · Updated{' '}
                    {formatDateTime(doc.updated_at)}
                  </p>
                  {doc.error_message && <p className="mt-1 text-xs text-[#F2F2ED]/80">{doc.error_message}</p>}
                </div>

                {owner && (
                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      loading={busyDocId === doc.id}
                      icon={<RefreshCw className="h-3.5 w-3.5" />}
                      onClick={() => void handleReindex(doc.id)}
                    >
                      Re-index
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busyDocId === doc.id}
                      icon={<Trash2 className="h-3.5 w-3.5" />}
                      onClick={() => void handleDelete(doc.id, doc.title)}
                    >
                      Remove
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        {!owner && (
          <p className="text-xs text-[#898989]">
            Staff can search and cite uploaded documents in AI Studio; only the business owner can upload or remove documents.
          </p>
        )}
      </CardBody>
    </Card>
  )
}

function CatalogueIndexCard() {
  const queryClient = useQueryClient()
  const { push } = useToast()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()

  const indexQuery = useQuery({
    queryKey: ['product-embeddings'],
    queryFn: ({ signal }) => productsApi.embeddingsStatus(signal),
  })

  async function rebuild() {
    setBusy(true)
    setError(undefined)
    try {
      let res = await productsApi.rebuildEmbeddings()
      for (let step = 0; step < 25 && res.indexed < res.active_products; step += 1) {
        const next = await productsApi.rebuildEmbeddings()
        if (next.indexed <= res.indexed) {
          res = next
          break
        }
        res = next
      }
      await queryClient.invalidateQueries({ queryKey: ['product-embeddings'] })
      push({ variant: 'success', title: `${res.indexed} of ${res.active_products} products indexed` })
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const state = indexQuery.data

  return (
    <Card>
      <CardHeader
        title="Semantic Catalogue Index"
        description="PostgreSQL trigram matching and optional vector embeddings"
      />
      <CardBody className="space-y-4">
        <ErrorNotice error={indexQuery.error ?? error} retry={() => indexQuery.refetch()} />
        {indexQuery.isLoading && !state && <LoadingState text="Checking index status…" />}
        {state && (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm text-[#F2F2ED]">
              {state.model
                ? `${state.indexed} of ${state.active_products} active products indexed by ${state.model} (${state.engine}).`
                : 'Configure an embedding model on the backend to enable semantic suggestions.'}
            </p>
            {state.model && (
              <Button variant="secondary" size="sm" loading={busy} onClick={() => void rebuild()}>
                {state.indexed > 0 && state.indexed < state.active_products
                  ? 'Index next batch'
                  : 'Rebuild catalogue index'}
              </Button>
            )}
          </div>
        )}
      </CardBody>
    </Card>
  )
}

function StaffAccountsCard() {
  const queryClient = useQueryClient()
  const { push } = useToast()
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()

  const staffQuery = useQuery({
    queryKey: ['staff-accounts'],
    queryFn: ({ signal }) => settingsApi.listStaff(signal),
  })

  async function createStaff(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setBusy(true)
    setError(undefined)
    try {
      await settingsApi.createStaff({
        name: String(form.get('name')),
        email: String(form.get('email')),
        password: String(form.get('password')),
      })
      setAdding(false)
      await queryClient.invalidateQueries({ queryKey: ['staff-accounts'] })
      push({ variant: 'success', title: 'Staff member added' })
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader
        title="Employees & Roles"
        description="Staff can handle customers, enquiries, draft quotes, and follow-ups; owners retain approval rights."
        icon={<UsersRound className="h-4 w-4" />}
        action={
          !adding && (
            <Button variant="secondary" size="sm" onClick={() => setAdding(true)}>
              Add staff member
            </Button>
          )
        }
      />
      <CardBody className="space-y-4">
        <ErrorNotice error={staffQuery.error ?? error} retry={() => staffQuery.refetch()} />
        {staffQuery.isLoading && !staffQuery.data && <LoadingState text="Loading staff…" />}
        {staffQuery.data?.length === 0 && !adding && (
          <EmptyState title="No staff accounts yet" description="Add team members to collaborate in this workspace." />
        )}
        {staffQuery.data && staffQuery.data.length > 0 && (
          <ul className="divide-y divide-white/6 rounded-xl border border-white/8 bg-[#000000] px-4">
            {staffQuery.data.map((person) => (
              <li key={person.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                <div>
                  <p className="font-medium text-[#F2F2ED]">{person.name}</p>
                  <p className="text-xs text-[#898989]">{person.email}</p>
                </div>
                <Badge tone="neutral">{person.role}</Badge>
              </li>
            ))}
          </ul>
        )}

        {adding && (
          <form onSubmit={createStaff} className="grid gap-4 rounded-xl border border-white/10 bg-[#000000] p-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Full name">
                <Input name="name" required maxLength={120} />
              </Field>
              <Field label="Email">
                <Input name="email" type="email" required maxLength={254} />
              </Field>
              <Field label="Initial password" hint="Min 12 chars">
                <Input name="password" type="password" required minLength={12} maxLength={128} autoComplete="new-password" />
              </Field>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setAdding(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={busy}>
                Create staff account
              </Button>
            </div>
          </form>
        )}
      </CardBody>
    </Card>
  )
}
