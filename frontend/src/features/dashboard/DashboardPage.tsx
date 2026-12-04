import { lazy, Suspense, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  MessageSquare,
  Plus,
  Sparkles,
  UsersRound,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { Account } from '../../api/client'
import { dashboardApi } from '../../api/dashboard.api'
import { enquiriesApi } from '../../api/enquiries.api'
import { followupsApi } from '../../api/followups.api'
import { quotationsApi } from '../../api/quotations.api'
import { AuditTimeline } from '../../components/domain/AuditTimeline'
import { AiOrbFallback } from '../../components/three/WebGLFallback'
import { Badge, StatusPill } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card, CardBody, CardHeader } from '../../components/ui/Card'
import { InteractiveCard } from '../../components/ui/InteractiveCard'
import { PageHeader } from '../../components/ui/PageHeader'
import { EmptyState, ErrorNotice, LoadingState } from '../../components/ui/States'
import { DataTable } from '../../components/ui/Table'
import { Tabs } from '../../components/ui/Tabs'
import { formatDate, formatLabel, formatPrice } from '../../lib/format'

const DashboardAccent3D = lazy(() => import('../../components/three/DashboardAccent3D'))

export function DashboardPage({ account }: { account: Account }) {
  const isOwner = account.role === 'owner'
  const [chartTab, setChartTab] = useState<'trends' | 'pipeline'>('trends')

  const dashQuery = useQuery({
    queryKey: ['dashboard'],
    queryFn: ({ signal }) => dashboardApi.get(signal),
  })

  const enquiriesQuery = useQuery({
    queryKey: ['enquiries'],
    queryFn: ({ signal }) => enquiriesApi.list(signal),
  })

  const quotesQuery = useQuery({
    queryKey: ['quotations'],
    queryFn: ({ signal }) => quotationsApi.list(signal),
  })

  const followUpsQuery = useQuery({
    queryKey: ['follow-ups'],
    queryFn: ({ signal }) => followupsApi.list(signal),
  })

  const data = dashQuery.data
  const allEnquiries = enquiriesQuery.data ?? []
  const allQuotes = quotesQuery.data ?? []
  const recentEnquiries = allEnquiries.slice(0, 6)
  const approvedOrders = allQuotes.filter((q) => q.status === 'APPROVED').slice(0, 5)
  const pendingQuotes = allQuotes.filter((q) => q.status === 'PENDING_APPROVAL').slice(0, 5)
  const upcomingFollowUps = (followUpsQuery.data ?? []).filter((f) => f.status === 'PENDING').slice(0, 5)

  const dailyTrends = useMemo(() => {
    const map = new Map<string, { label: string; enquiries: number; quotations: number }>()
    const addEntry = (iso: string, key: 'enquiries' | 'quotations') => {
      const dateKey = iso.slice(0, 10)
      const label = formatDate(iso)
      const existing = map.get(dateKey) ?? { label, enquiries: 0, quotations: 0 }
      existing[key] += 1
      map.set(dateKey, existing)
    }
    for (const enq of allEnquiries) addEntry(enq.created_at, 'enquiries')
    for (const quote of allQuotes) addEntry(quote.created_at, 'quotations')
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-8)
      .map(([, val]) => val)
  }, [allEnquiries, allQuotes])

  const statusDistribution = useMemo(() => {
    if (!data) return []
    return [
      ...Object.entries(data.enquiry_statuses).map(([key, count]) => ({
        name: formatLabel(key),
        count,
        kind: 'enquiry' as const,
      })),
      ...Object.entries(data.quotation_statuses).map(([key, count]) => ({
        name: formatLabel(key),
        count,
        kind: 'quotation' as const,
      })),
    ]
  }, [data])

  const conversionRate =
    data && data.total_enquiries > 0
      ? Math.round((data.approved_quotations / data.total_enquiries) * 100)
      : 0

  const healthyProducts = data ? Math.max(0, data.total_products - data.low_stock_products) : 0
  const inventoryHealthPct =
    data && data.total_products > 0 ? Math.round((healthyProducts / data.total_products) * 100) : 100

  return (
    <div className="space-y-8">
      {/* Main Overview Header with Subtle 3D Geometric Accent */}
      <PageHeader
        eyebrow={`${isOwner ? 'Owner' : 'Staff'} Workspace`}
        title={`Welcome back, ${account.name.split(' ')[0] ?? account.name}`}
        description="Track enquiries, approved orders, pending quotations, customer records, inventory alerts, and follow-up schedules."
        badge={
          <div className="flex items-center gap-2.5">
            <Badge tone="neutral">{isOwner ? 'Owner Access' : 'Staff Access'}</Badge>
            <span className="inline-flex items-center rounded-xl border border-[#202020] bg-[#050505] p-0.5">
              <Suspense fallback={<AiOrbFallback size={32} />}>
                <DashboardAccent3D size={32} />
              </Suspense>
            </span>
          </div>
        }
        actions={
          <div className="flex flex-wrap gap-2.5">
            <Link to="/chat">
              <Button variant="secondary" icon={<Sparkles className="h-4 w-4" />}>
                Open AI Studio
              </Button>
            </Link>
            <Link to="/enquiries?new=1">
              <Button variant="primary" icon={<Plus className="h-4 w-4" />}>
                New Enquiry
              </Button>
            </Link>
          </div>
        }
      />

      <ErrorNotice error={dashQuery.error} retry={() => dashQuery.refetch()} />
      {dashQuery.isLoading && !data && <LoadingState text="Loading business overview…" />}

      {data && (
        <>
          {/* Key Business Metrics with Subtle 3D Interactive Cards */}
          <section aria-label="Key business metrics" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {[
              {
                to: '/enquiries',
                label: 'Enquiries',
                value: data.total_enquiries,
                sub: 'View enquiries',
                icon: MessageSquare,
                highlight: false,
              },
              {
                to: '/quotations?status=APPROVED',
                label: 'Approved Orders',
                value: data.approved_quotations,
                sub: `${data.completed_workflows} completed workflows`,
                icon: CheckCircle2,
                highlight: false,
              },
              {
                to: '/quotations?status=PENDING_APPROVAL',
                label: 'Pending Quotations',
                value: data.pending_quotations,
                sub: 'Review approvals',
                icon: ClipboardCheck,
                highlight: false,
              },
              {
                to: '/customers',
                label: 'Customers',
                value: data.total_customers,
                sub: 'Open directory',
                icon: UsersRound,
                highlight: false,
              },
              {
                to: '/inventory?low=true',
                label: 'Inventory Alerts',
                value: data.low_stock_products,
                sub: `Out of ${data.total_products} active items`,
                icon: data.low_stock_products > 0 ? AlertTriangle : Boxes,
                highlight: data.low_stock_products > 0,
              },
            ].map((metric, idx) => (
              <motion.div
                key={metric.label}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, delay: idx * 0.04 }}
              >
                <Link to={metric.to} className="block h-full">
                  <InteractiveCard
                    tiltIntensity={2.5}
                    className={`h-full p-5 ${metric.highlight ? 'border-[#898989]/70' : ''}`}
                  >
                    <div className="flex items-center justify-between text-xs text-[#898989]">
                      <span>{metric.label}</span>
                      <metric.icon className="h-4 w-4 text-[#B8B8B0]" />
                    </div>
                    <p className="font-mono-num mt-3 text-3xl font-semibold tracking-tight text-[#F2F2ED]">
                      {metric.value}
                    </p>
                    <p className="mt-2 inline-flex items-center gap-1 text-xs text-[#B8B8B0]">
                      {metric.sub} <ArrowUpRight className="h-3.5 w-3.5" />
                    </p>
                  </InteractiveCard>
                </Link>
              </motion.div>
            ))}
          </section>

          {/* Analytics Section */}
          <section aria-label="Business analytics" className="grid gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-7">
              <CardHeader
                title="Order & Quotation Trends"
                description="Enquiry intake and quotation throughput across your workspace"
                action={
                  <Tabs
                    value={chartTab}
                    onChange={setChartTab}
                    options={[
                      { value: 'trends', label: 'Daily Volume' },
                      { value: 'pipeline', label: 'By Status' },
                    ]}
                  />
                }
              />
              <CardBody className="space-y-5">
                {chartTab === 'trends' ? (
                  dailyTrends.length > 0 ? (
                    <div className="h-60 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={dailyTrends} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                          <defs>
                            <linearGradient id="bwQuotationFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#F2F2ED" stopOpacity={0.3} />
                              <stop offset="95%" stopColor="#F2F2ED" stopOpacity={0.02} />
                            </linearGradient>
                            <linearGradient id="bwEnquiryFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#898989" stopOpacity={0.28} />
                              <stop offset="95%" stopColor="#898989" stopOpacity={0.02} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid stroke="#202020" strokeDasharray="3 3" vertical={false} />
                          <XAxis
                            dataKey="label"
                            stroke="#898989"
                            fontSize={11}
                            tickLine={false}
                            axisLine={{ stroke: '#202020' }}
                          />
                          <YAxis
                            stroke="#898989"
                            fontSize={11}
                            allowDecimals={false}
                            tickLine={false}
                            axisLine={false}
                          />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: '#050505',
                              border: '1px solid #202020',
                              borderRadius: '12px',
                              color: '#F2F2ED',
                              fontSize: '12px',
                            }}
                          />
                          <Area
                            type="monotone"
                            dataKey="enquiries"
                            name="Enquiries"
                            stroke="#898989"
                            strokeWidth={2}
                            fillOpacity={1}
                            fill="url(#bwEnquiryFill)"
                            isAnimationActive
                          />
                          <Area
                            type="monotone"
                            dataKey="quotations"
                            name="Quotations"
                            stroke="#F2F2ED"
                            strokeWidth={2}
                            fillOpacity={1}
                            fill="url(#bwQuotationFill)"
                            isAnimationActive
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <EmptyState
                      title="No trend data yet"
                      description="Trends populate automatically as enquiries and quotations are recorded."
                    />
                  )
                ) : statusDistribution.length > 0 ? (
                  <div className="h-60 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={statusDistribution} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                        <CartesianGrid stroke="#202020" strokeDasharray="3 3" vertical={false} />
                        <XAxis
                          dataKey="name"
                          stroke="#898989"
                          fontSize={11}
                          tickLine={false}
                          axisLine={{ stroke: '#202020' }}
                        />
                        <YAxis
                          stroke="#898989"
                          fontSize={11}
                          allowDecimals={false}
                          tickLine={false}
                          axisLine={false}
                        />
                        <Tooltip
                          cursor={{ fill: 'rgba(242,242,237,0.06)' }}
                          contentStyle={{
                            backgroundColor: '#050505',
                            border: '1px solid #202020',
                            borderRadius: '12px',
                            color: '#F2F2ED',
                            fontSize: '12px',
                          }}
                        />
                        <Bar dataKey="count" name="Records" radius={[6, 6, 0, 0]} isAnimationActive>
                          {statusDistribution.map((entry, idx) => (
                            <Cell
                              key={`${entry.name}-${idx}`}
                              fill={entry.kind === 'quotation' ? '#F2F2ED' : '#898989'}
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <EmptyState
                    title="No pipeline records yet"
                    description="Create an enquiry to see status breakdowns."
                  />
                )}

                <div className="grid gap-3 border-t border-[#202020] pt-4 sm:grid-cols-3">
                  <div className="rounded-xl border border-[#202020] bg-[#050505] px-3.5 py-2.5">
                    <p className="text-[11px] text-[#898989]">Measured Workflows</p>
                    <p className="font-mono-num mt-0.5 text-base font-semibold text-[#F2F2ED]">
                      {data.measured_workflows}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#202020] bg-[#050505] px-3.5 py-2.5">
                    <p className="text-[11px] text-[#898989]">Avg. AI Extraction</p>
                    <p className="font-mono-num mt-0.5 text-base font-semibold text-[#F2F2ED]">
                      {data.measured_workflows ? `${(data.measured_processing_ms / 1000).toFixed(2)} s` : '—'}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#202020] bg-[#050505] px-3.5 py-2.5">
                    <p className="text-[11px] text-[#898989]">Estimated Time Saved</p>
                    <p className="font-mono-num mt-0.5 text-base font-semibold text-[#F2F2ED]">
                      {data.estimated_savings_ms !== null && data.measured_workflows
                        ? `${(data.estimated_savings_ms / 60000).toFixed(1)} min`
                        : '—'}
                    </p>
                  </div>
                </div>
              </CardBody>
            </Card>

            {/* Right: Enquiry Conversion & Inventory Overview */}
            <div className="grid gap-6 lg:col-span-5">
              <Card>
                <CardHeader
                  title="Enquiry Conversion"
                  description="Approved quotations relative to total incoming enquiries"
                  action={
                    <span className="font-mono-num text-xl font-semibold text-[#F2F2ED]">
                      {conversionRate}%
                    </span>
                  }
                />
                <CardBody className="space-y-4">
                  <div>
                    <div className="mb-2 flex justify-between text-xs text-[#898989]">
                      <span>Conversion Rate</span>
                      <span className="font-mono-num text-[#F2F2ED]">
                        {data.approved_quotations} / {data.total_enquiries}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#202020]">
                      <div
                        className="h-full rounded-full bg-[#F2F2ED] transition-all duration-500"
                        style={{ width: `${Math.min(100, conversionRate)}%` }}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <div className="rounded-xl border border-[#202020] bg-[#050505] p-3">
                      <p className="text-[11px] text-[#898989]">Completed</p>
                      <p className="font-mono-num mt-1 text-lg font-semibold text-[#F2F2ED]">
                        {data.completed_workflows}
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#202020] bg-[#050505] p-3">
                      <p className="text-[11px] text-[#898989]">Pending Approval</p>
                      <p className="font-mono-num mt-1 text-lg font-semibold text-[#F2F2ED]">
                        {data.pending_quotations}
                      </p>
                    </div>
                  </div>
                </CardBody>
              </Card>

              <Card>
                <CardHeader
                  title="Inventory Overview"
                  description={`${healthyProducts} of ${data.total_products} products adequately stocked`}
                  action={
                    <Link to="/inventory" className="text-xs font-medium text-[#F2F2ED] hover:underline">
                      Manage stock →
                    </Link>
                  }
                />
                <CardBody className="space-y-4">
                  <div>
                    <div className="mb-2 flex justify-between text-xs text-[#898989]">
                      <span>Stock Health</span>
                      <span className="font-mono-num text-[#F2F2ED]">{inventoryHealthPct}%</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#202020]">
                      <div
                        className="h-full rounded-full bg-[#F2F2ED] transition-all duration-500"
                        style={{ width: `${inventoryHealthPct}%` }}
                      />
                    </div>
                  </div>
                  {data.low_stock.length > 0 ? (
                    <ul className="divide-y divide-[#202020]">
                      {data.low_stock.slice(0, 3).map((item) => (
                        <li key={item.id}>
                          <Link
                            to={`/inventory/${item.id}`}
                            className="flex items-center justify-between gap-3 py-2.5 text-xs hover:text-[#F2F2ED]"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-medium text-[#F2F2ED]">{item.name}</p>
                              <p className="font-mono-num text-[11px] text-[#898989]">
                                {item.sku} · Min {item.min_stock}
                              </p>
                            </div>
                            <Badge tone="bad">
                              {item.available} {item.unit}
                            </Badge>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-[#B8B8B0]">
                      All active items are above minimum reorder levels.
                    </p>
                  )}
                </CardBody>
              </Card>
            </div>
          </section>

          {/* Business Activity: Recent Enquiries + Orders & Quotations */}
          <section aria-label="Orders and enquiries" className="grid gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-7">
              <CardHeader
                title="Recent Enquiries"
                description="Latest customer requests in your pipeline"
                icon={<MessageSquare className="h-4 w-4" />}
                action={
                  <Link to="/enquiries" className="inline-flex items-center gap-1 text-xs font-medium text-[#F2F2ED] hover:underline">
                    View all <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                }
              />
              {recentEnquiries.length > 0 ? (
                <DataTable headers={['Reference', 'Customer', 'Request', 'Status', 'Date']}>
                  {recentEnquiries.map((enq) => (
                    <tr key={enq.id} className="transition-colors hover:bg-[#111111]">
                      <td className="font-mono-num px-4 py-3.5 pl-5 text-xs font-semibold text-[#F2F2ED]">
                        <Link to={`/enquiries/${enq.id}`} className="hover:underline">
                          {enq.reference}
                        </Link>
                      </td>
                      <td className="px-4 py-3.5 text-sm font-medium text-[#F2F2ED]">{enq.customer.name}</td>
                      <td className="max-w-[220px] truncate px-4 py-3.5 text-xs text-[#B8B8B0]">{enq.message}</td>
                      <td className="px-4 py-3.5">
                        <StatusPill value={enq.state} />
                      </td>
                      <td className="px-4 py-3.5 pr-5 text-xs text-[#898989]">{formatDate(enq.created_at)}</td>
                    </tr>
                  ))}
                </DataTable>
              ) : (
                <EmptyState title="No enquiries yet" description="New customer requests will appear here." />
              )}
            </Card>

            <div className="grid gap-6 lg:col-span-5">
              <Card>
                <CardHeader
                  title="Pending Quotations"
                  description={`${data.pending_quotations} quotation${data.pending_quotations === 1 ? '' : 's'} awaiting approval`}
                  icon={<ClipboardCheck className="h-4 w-4" />}
                  action={
                    <Link
                      to="/quotations?status=PENDING_APPROVAL"
                      className="text-xs font-medium text-[#F2F2ED] hover:underline"
                    >
                      Review queue
                    </Link>
                  }
                />
                {pendingQuotes.length > 0 ? (
                  <ul className="divide-y divide-[#202020] px-5">
                    {pendingQuotes.map((quote) => (
                      <li key={quote.id}>
                        <Link
                          to={`/quotations/${quote.id}`}
                          className="flex items-center justify-between gap-3 py-3 text-xs transition-colors hover:bg-[#111111]"
                        >
                          <div className="min-w-0">
                            <p className="font-mono-num font-semibold text-[#F2F2ED]">{quote.number}</p>
                            <p className="truncate text-[#B8B8B0]">{quote.customer_name}</p>
                          </div>
                          <span className="font-mono-num shrink-0 font-semibold text-[#F2F2ED]">
                            {formatPrice(quote.total, quote.currency)}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState title="No pending quotations" description="All reviewed quotations are up to date." />
                )}
              </Card>

              <Card>
                <CardHeader
                  title="Recent Orders"
                  description="Latest approved quotations confirmed for fulfilment"
                  icon={<CheckCircle2 className="h-4 w-4" />}
                  action={
                    <Link
                      to="/quotations?status=APPROVED"
                      className="text-xs font-medium text-[#F2F2ED] hover:underline"
                    >
                      All orders
                    </Link>
                  }
                />
                {approvedOrders.length > 0 ? (
                  <ul className="divide-y divide-[#202020] px-5">
                    {approvedOrders.map((quote) => (
                      <li key={quote.id}>
                        <Link
                          to={`/quotations/${quote.id}`}
                          className="flex items-center justify-between gap-3 py-3 text-xs transition-colors hover:bg-[#111111]"
                        >
                          <div className="min-w-0">
                            <p className="font-mono-num font-semibold text-[#F2F2ED]">{quote.number}</p>
                            <p className="truncate text-[#B8B8B0]">
                              {quote.customer_name} · {formatDate(quote.created_at)}
                            </p>
                          </div>
                          <span className="font-mono-num shrink-0 font-semibold text-[#F2F2ED]">
                            {formatPrice(quote.total, quote.currency)}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState title="No approved orders yet" description="Approved quotations appear here." />
                )}
              </Card>
            </div>
          </section>

          {/* Lower Business Activity & Follow-up Tasks */}
          <section aria-label="Activity and follow-ups" className="grid gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-7">
              <CardHeader
                title="Business Activity & Inventory Updates"
                description="Audit-logged events across quotations, inventory adjustments, and workspace updates"
                action={
                  <Link to="/activity" className="inline-flex items-center gap-1 text-xs font-medium text-[#F2F2ED] hover:underline">
                    Full ledger <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                }
              />
              <AuditTimeline events={data.recent_activity} />
            </Card>

            <Card className="lg:col-span-5">
              <CardHeader
                title="Follow-up Tasks"
                description={`${data.pending_follow_ups} scheduled customer check-in${data.pending_follow_ups === 1 ? '' : 's'}`}
                icon={<Clock3 className="h-4 w-4" />}
                action={
                  <Link to="/follow-ups" className="text-xs font-medium text-[#F2F2ED] hover:underline">
                    Manage tasks
                  </Link>
                }
              />
              {upcomingFollowUps.length > 0 ? (
                <ul className="divide-y divide-[#202020] px-5">
                  {upcomingFollowUps.map((task) => (
                    <li key={task.id} className="flex items-center justify-between gap-3 py-3.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-[#F2F2ED]">{task.title}</p>
                        <p className="mt-0.5 truncate text-xs text-[#B8B8B0]">
                          {task.customer_name}
                          {task.quote_number ? ` · ${task.quote_number}` : ''}
                        </p>
                      </div>
                      <Badge tone="warn">Due {formatDate(task.due_date)}</Badge>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState title="No pending follow-ups" description="Tasks appear automatically on quote approval." />
              )}
            </Card>
          </section>
        </>
      )}
    </div>
  )
}
