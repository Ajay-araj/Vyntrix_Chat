import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { Plus, Search, UsersRound } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import type { Customer } from '../../api/client'
import { customersApi } from '../../api/customers.api'
import { enquiriesApi } from '../../api/enquiries.api'
import { quotationsApi } from '../../api/quotations.api'
import { useToast } from '../../hooks/useToast'
import { StatusPill } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card, CardBody, CardHeader } from '../../components/ui/Card'
import { Field, Input, Textarea } from '../../components/ui/Input'
import { ConfirmDialog } from '../../components/ui/Modal'
import { PageHeader } from '../../components/ui/PageHeader'
import { EmptyState, ErrorNotice, LoadingState } from '../../components/ui/States'
import { formatDate, formatPrice } from '../../lib/format'

const customerSchema = z.object({
  name: z.string().min(2, 'Customer name is required').max(120),
  email: z.string().email('Enter a valid email').or(z.literal('')).optional(),
  phone: z.string().max(40).optional(),
  address: z.string().max(320).optional(),
})

export function CustomersPage({ owner }: { owner: boolean }) {
  const { id } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [creating, setCreating] = useState(false)

  const listQuery = useQuery({
    queryKey: ['customers', search],
    queryFn: ({ signal }) => customersApi.list(search, undefined, signal),
  })

  const detailQuery = useQuery({
    queryKey: ['customer', id],
    queryFn: ({ signal }) => customersApi.get(id!, signal),
    enabled: Boolean(id) && !creating,
  })

  const enquiriesQuery = useQuery({
    queryKey: ['enquiries'],
    queryFn: ({ signal }) => enquiriesApi.list(signal),
    enabled: Boolean(detailQuery.data),
  })

  const quotesQuery = useQuery({
    queryKey: ['quotations'],
    queryFn: ({ signal }) => quotationsApi.list(signal),
    enabled: Boolean(detailQuery.data),
  })

  const customers = listQuery.data ?? []
  const selected = creating ? undefined : detailQuery.data

  const customerEnquiries = selected
    ? (enquiriesQuery.data ?? []).filter((e) => e.customer.id === selected.id)
    : []
  const customerQuotes = selected
    ? (quotesQuery.data ?? []).filter((q) => q.customer_name === selected.name)
    : []

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customers"
        description="Manage customer contacts, addresses, enquiry history, and quotations."
        actions={
          <Button
            variant="primary"
            icon={<Plus className="h-4 w-4" />}
            onClick={() => setCreating(true)}
          >
            Add customer
          </Button>
        }
      />

      <ErrorNotice error={listQuery.error ?? detailQuery.error} retry={() => listQuery.refetch()} />

      <div className="grid items-start gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-4">
          <CardHeader title="Directory" description={`${customers.length} contacts`} icon={<UsersRound className="h-4 w-4" />} />
          <div className="border-b border-white/8 p-3.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#898989]" />
              <Input
                aria-label="Search customers"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Name, email, or phone…"
                className="pl-9"
              />
            </div>
          </div>

          {listQuery.isLoading && !listQuery.data && <LoadingState text="Loading customers…" />}

          {listQuery.data && customers.length === 0 ? (
            <EmptyState title="No customers found" />
          ) : (
            <ul className="max-h-[65vh] divide-y divide-white/6 overflow-y-auto">
              {customers.map((c) => {
                const isSelected = !creating && String(c.id) === id
                return (
                  <li key={c.id}>
                    <Link
                      to={`/customers/${c.id}`}
                      onClick={() => setCreating(false)}
                      className={`block border-l-2 px-4 py-3.5 transition-colors ${
                        isSelected
                          ? 'border-[#F2F2ED] bg-[#F2F2ED]/10'
                          : 'border-transparent hover:bg-white/[0.03]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-semibold text-[#F2F2ED]">{c.name}</p>
                        {!c.active && <StatusPill value="INACTIVE" />}
                      </div>
                      <p className="mt-0.5 truncate text-xs text-[#898989]">
                        {c.email || c.phone || c.contact || 'No contact details'}
                      </p>
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
        </Card>

        <div className="space-y-6 lg:col-span-8">
          {creating || selected ? (
            <>
              <CustomerEditorCard
                key={creating ? 'new' : selected?.id}
                customer={selected}
                owner={owner}
                onSaved={async (saved) => {
                  setCreating(false)
                  await Promise.all([
                    queryClient.invalidateQueries({ queryKey: ['customers'] }),
                    queryClient.invalidateQueries({ queryKey: ['customer', String(saved.id)] }),
                  ])
                  navigate(`/customers/${saved.id}`)
                }}
                onClose={() => {
                  setCreating(false)
                  navigate('/customers')
                }}
              />

              {selected && (
                <div className="grid gap-6 md:grid-cols-2">
                  <Card>
                    <CardHeader title="Enquiry History" description={`${customerEnquiries.length} enquiries`} />
                    {customerEnquiries.length > 0 ? (
                      <ul className="divide-y divide-white/6 px-5">
                        {customerEnquiries.map((enq) => (
                          <li key={enq.id} className="py-3">
                            <Link to={`/enquiries/${enq.id}`} className="flex items-center justify-between gap-2 hover:text-[#F2F2ED]">
                              <span className="text-xs font-semibold text-[#F2F2ED]">{enq.reference}</span>
                              <StatusPill value={enq.state} />
                            </Link>
                            <p className="mt-1 line-clamp-1 text-xs text-[#898989]">{enq.message}</p>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <EmptyState title="No enquiries yet" />
                    )}
                  </Card>

                  <Card>
                    <CardHeader title="Quotation History" description={`${customerQuotes.length} quotations`} />
                    {customerQuotes.length > 0 ? (
                      <ul className="divide-y divide-white/6 px-5">
                        {customerQuotes.map((q) => (
                          <li key={q.id} className="py-3">
                            <Link to={`/quotations/${q.id}`} className="flex items-center justify-between gap-2 hover:text-[#F2F2ED]">
                              <span className="text-xs font-semibold text-[#F2F2ED]">{q.number}</span>
                              <StatusPill value={q.status} />
                            </Link>
                            <p className="font-mono-num mt-1 text-xs text-[#898989]">
                              {formatPrice(q.total, q.currency)} · {formatDate(q.created_at)}
                            </p>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <EmptyState title="No quotations yet" />
                    )}
                  </Card>
                </div>
              )}
            </>
          ) : (
            <Card>
              {detailQuery.isLoading ? (
                <LoadingState text="Loading customer profile…" />
              ) : (
                <EmptyState
                  title="Select a customer"
                  description="Choose a contact from the directory or create a new customer."
                />
              )}
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}

function CustomerEditorCard({
  customer,
  owner,
  onSaved,
  onClose,
}: {
  customer?: Customer
  owner: boolean
  onSaved: (customer: Customer) => Promise<void>
  onClose: () => void
}) {
  const { push } = useToast()
  const [confirmDeactivate, setConfirmDeactivate] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof customerSchema>>({
    resolver: zodResolver(customerSchema),
    defaultValues: {
      name: customer?.name ?? '',
      email: customer?.email ?? '',
      phone: customer?.phone ?? '',
      address: customer?.address ?? '',
    },
  })

  const onSubmit = handleSubmit(async (values) => {
    setError(undefined)
    try {
      const payload = {
        name: values.name,
        email: values.email?.trim() || null,
        phone: values.phone?.trim() || null,
        address: values.address?.trim() || null,
      }
      const saved = customer
        ? await customersApi.update(customer.id, payload)
        : await customersApi.create(payload)
      await onSaved(saved)
      push({ variant: 'success', title: customer ? 'Customer updated' : 'Customer added' })
    } catch (err) {
      setError(err)
    }
  })

  async function deactivate() {
    if (!customer) return
    setBusy(true)
    setError(undefined)
    try {
      const saved = await customersApi.deactivate(customer.id)
      setConfirmDeactivate(false)
      await onSaved(saved)
      push({ variant: 'info', title: 'Customer deactivated' })
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader
        title={customer ? customer.name : 'New Customer'}
        description={customer ? `Created ${formatDate(customer.created_at)}` : 'Add a contact for enquiries and follow-ups'}
        action={customer && <StatusPill value={customer.active ? 'ACTIVE' : 'INACTIVE'} />}
      />
      <CardBody>
        <form onSubmit={onSubmit} className="grid gap-4">
          <Field label="Customer name" error={errors.name?.message}>
            <Input {...register('name')} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Email" error={errors.email?.message}>
              <Input type="email" {...register('email')} />
            </Field>
            <Field label="Phone" error={errors.phone?.message}>
              <Input type="tel" {...register('phone')} />
            </Field>
          </div>
          <Field label="Address" error={errors.address?.message}>
            <Textarea rows={2} {...register('address')} />
          </Field>
          {customer?.contact && (
            <p className="text-xs text-[#898989]">Enquiry contact note: {customer.contact}</p>
          )}
          <ErrorNotice error={error} />
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex gap-2">
              <Button type="submit" variant="primary" loading={isSubmitting}>
                Save customer
              </Button>
              {owner && customer?.active && (
                <Button variant="danger" onClick={() => setConfirmDeactivate(true)} disabled={busy}>
                  Deactivate
                </Button>
              )}
            </div>
            <Button variant="ghost" onClick={onClose} disabled={isSubmitting || busy}>
              Close
            </Button>
          </div>
        </form>
      </CardBody>

      <ConfirmDialog
        open={confirmDeactivate}
        onClose={() => setConfirmDeactivate(false)}
        onConfirm={deactivate}
        title="Deactivate customer?"
        description="Existing enquiries and quotations keep their historical records, while new enquiries will hide this contact from active selection."
        confirmLabel="Deactivate customer"
        tone="danger"
        loading={busy}
      />
    </Card>
  )
}
