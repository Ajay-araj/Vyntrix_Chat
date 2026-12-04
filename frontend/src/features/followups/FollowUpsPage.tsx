import { useState } from 'react'
import type { FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarClock, CheckCircle2, MessageSquare, Plus } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import type { FollowUp } from '../../api/client'
import { customersApi } from '../../api/customers.api'
import { followupsApi } from '../../api/followups.api'
import { useToast } from '../../hooks/useToast'
import { Badge, StatusPill } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card, CardBody, CardHeader } from '../../components/ui/Card'
import { Field, Input, Select } from '../../components/ui/Input'
import { PageHeader } from '../../components/ui/PageHeader'
import { EmptyState, ErrorNotice, LoadingState } from '../../components/ui/States'
import { Tabs } from '../../components/ui/Tabs'
import { formatDate } from '../../lib/format'

export function FollowUpsPage() {
  const queryClient = useQueryClient()
  const { push } = useToast()
  const [params, setParams] = useSearchParams()
  const statusFilter = params.get('status') ?? ''
  const [creating, setCreating] = useState(false)

  const query = useQuery({
    queryKey: ['follow-ups'],
    queryFn: ({ signal }) => followupsApi.list(signal),
  })

  const todayIso = new Date().toISOString().slice(0, 10)
  const items = query.data ?? []
  const overdueCount = items.filter((i) => i.status === 'PENDING' && i.due_date < todayIso).length
  const visible = items.filter((item) => {
    if (statusFilter === 'OVERDUE') return item.status === 'PENDING' && item.due_date < todayIso
    return !statusFilter || item.status === statusFilter
  })

  return (
    <div className="space-y-6">
      <PageHeader
        title="Follow-ups"
        description="Track customer reminders, overdue tasks, and quotation check-ins."
        badge={overdueCount > 0 ? <Badge tone="bad">{overdueCount} overdue</Badge> : undefined}
        actions={
          <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => setCreating((v) => !v)}>
            {creating ? 'Close form' : 'New follow-up'}
          </Button>
        }
      />

      <ErrorNotice error={query.error} retry={() => query.refetch()} />

      {creating && (
        <FollowUpCreateCard
          onCreated={async () => {
            setCreating(false)
            setParams({})
            await queryClient.invalidateQueries({ queryKey: ['follow-ups'] })
            push({ variant: 'success', title: 'Follow-up scheduled' })
          }}
          onCancel={() => setCreating(false)}
        />
      )}

      <Tabs
        value={statusFilter || 'ALL'}
        onChange={(val) => setParams(val === 'ALL' ? {} : { status: val })}
        options={[
          { value: 'ALL', label: 'All', badge: items.length },
          { value: 'PENDING', label: 'Pending', badge: items.filter((i) => i.status === 'PENDING').length },
          { value: 'OVERDUE', label: 'Overdue', badge: overdueCount },
          { value: 'COMPLETED', label: 'Completed', badge: items.filter((i) => i.status === 'COMPLETED').length },
          { value: 'CANCELLED', label: 'Cancelled', badge: items.filter((i) => i.status === 'CANCELLED').length },
        ]}
      />

      <Card>
        <CardHeader title="Follow-up Timeline" icon={<CalendarClock className="h-4 w-4" />} />
        {query.isLoading && !query.data && <LoadingState text="Loading follow-ups…" />}
        {query.data && visible.length === 0 ? (
          <EmptyState
            title="No follow-ups in this view"
            description="Schedule a reminder or select another status filter."
          />
        ) : (
          <div className="divide-y divide-white/6">
            {visible.map((item) => (
              <FollowUpRow
                key={`${item.id}-${item.status}-${item.notes}`}
                item={item}
                overdue={item.status === 'PENDING' && item.due_date < todayIso}
                onUpdated={() => queryClient.invalidateQueries({ queryKey: ['follow-ups'] })}
              />
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}

function FollowUpCreateCard({ onCreated, onCancel }: { onCreated: () => void; onCancel: () => void }) {
  const customersQuery = useQuery({
    queryKey: ['customers', 'active'],
    queryFn: ({ signal }) => customersApi.list('', true, signal),
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setBusy(true)
    setError(undefined)
    try {
      await followupsApi.create({
        customer_id: Number(form.get('customer_id')),
        title: String(form.get('title')),
        due_date: String(form.get('due_date')),
        notes: String(form.get('notes') ?? ''),
      })
      onCreated()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader title="Create Follow-up" />
      <CardBody>
        <form onSubmit={submit} className="grid gap-4">
          <Field label="Customer">
            <Select name="customer_id" required>
              <option value="">Choose a customer</option>
              {customersQuery.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Follow-up title">
              <Input name="title" required maxLength={120} placeholder="Confirm delivery schedule" />
            </Field>
            <Field label="Due date">
              <Input name="due_date" type="date" required />
            </Field>
          </div>
          <Field label="Notes" hint="Optional">
            <Input name="notes" maxLength={500} placeholder="Call before 4 PM" />
          </Field>
          <ErrorNotice error={error ?? customersQuery.error} />
          <div className="flex justify-end gap-2.5">
            <Button variant="ghost" onClick={onCancel} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={busy} disabled={!customersQuery.data?.length}>
              Create follow-up
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  )
}

function FollowUpRow({
  item,
  overdue,
  onUpdated,
}: {
  item: FollowUp
  overdue: boolean
  onUpdated: () => Promise<void>
}) {
  const { push } = useToast()
  const [status, setStatus] = useState(item.status)
  const [notes, setNotes] = useState(item.notes)
  const [preview, setPreview] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()

  async function save(nextStatus = status) {
    setBusy(true)
    setError(undefined)
    try {
      await followupsApi.update(item.id, { status: nextStatus, notes })
      await onUpdated()
      push({ variant: 'success', title: 'Follow-up updated' })
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  async function togglePreview() {
    if (preview) {
      setPreview('')
      return
    }
    setBusy(true)
    setError(undefined)
    try {
      const res = await followupsApi.preview(item.id)
      setPreview(res.message)
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <article className="space-y-3 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-sm font-semibold text-[#F2F2ED]">{item.title}</h3>
            <span className="text-xs text-[#898989]">· {item.customer_name}</span>
            {overdue && <Badge tone="bad">Overdue</Badge>}
          </div>
          <p className="mt-1 text-xs text-[#898989]">
            {item.quotation_id && (
              <>
                <Link to={`/quotations/${item.quotation_id}`} className="text-[#F2F2ED] hover:underline">
                  {item.quote_number}
                </Link>{' '}
                · Rev {item.version} ·{' '}
              </>
            )}
            Due {formatDate(item.due_date)}
          </p>
        </div>
        <StatusPill value={item.status} />
      </div>

      <div className="grid gap-3 sm:grid-cols-12">
        <div className="sm:col-span-3">
          <Select
            aria-label="Follow-up status"
            value={status}
            onChange={(e) => setStatus(e.target.value as FollowUp['status'])}
          >
            {(['PENDING', 'COMPLETED', 'CANCELLED'] as const).map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </Select>
        </div>
        <div className="sm:col-span-9">
          <Input
            aria-label="Follow-up notes"
            value={notes}
            maxLength={500}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Add context or customer response…"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          size="sm"
          loading={busy}
          disabled={item.status === status && item.notes === notes}
          onClick={() => void save()}
        >
          Save changes
        </Button>
        {item.status !== 'COMPLETED' && (
          <Button
            variant="secondary"
            size="sm"
            loading={busy}
            icon={<CheckCircle2 className="h-3.5 w-3.5 text-[#F2F2ED]" />}
            onClick={() => void save('COMPLETED')}
          >
            Mark completed
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          icon={<MessageSquare className="h-3.5 w-3.5" />}
          onClick={() => void togglePreview()}
        >
          {preview ? 'Hide preview' : 'Preview message'}
        </Button>
      </div>

      {preview && (
        <div className="rounded-xl border border-[#F2F2ED]/25 bg-[#F2F2ED]/8 p-3.5 text-xs text-[#F2F2ED]">
          <p className="font-semibold text-[#F2F2ED]">Simulated WhatsApp / SMS preview</p>
          <p className="mt-1 leading-relaxed text-[#F2F2ED]">{preview}</p>
        </div>
      )}

      <ErrorNotice error={error} />
    </article>
  )
}
