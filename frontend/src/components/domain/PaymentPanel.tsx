import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CreditCard, ShieldCheck } from 'lucide-react'
import { ApiError } from '../../api/client'
import type { Quote } from '../../api/client'
import { paymentsApi } from '../../api/payments.api'
import { formatPrice } from '../../lib/format'
import { StatusPill } from '../ui/Badge'
import { Button } from '../ui/Button'
import { ErrorNotice } from '../ui/States'

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void
    }
  }
}

export function PaymentPanel({ quotation, canPay }: { quotation: Quote; canPay: boolean }) {
  const queryClient = useQueryClient()
  const [actionError, setActionError] = useState<unknown>()
  const [busy, setBusy] = useState(false)

  const paymentQuery = useQuery({
    queryKey: ['payment', quotation.id],
    queryFn: ({ signal }) => paymentsApi.getByQuotation(quotation.id, signal),
    enabled: quotation.status === 'APPROVED',
    retry: false,
  })

  if (quotation.status !== 'APPROVED') return null

  const endpointUnavailable =
    paymentQuery.error instanceof ApiError && paymentQuery.error.code === 'endpoint_not_available'

  async function initiatePayment() {
    setBusy(true)
    setActionError(undefined)
    try {
      const order = await paymentsApi.createOrder(quotation.id)
      if (!window.Razorpay) {
        throw new ApiError(
          'Razorpay checkout script is not loaded yet. Payment order was created server-side; complete checkout once Razorpay SDK is configured.',
          'razorpay_sdk_unavailable',
          order,
        )
      }

      const rzp = new window.Razorpay({
        key: order.razorpay_key_id,
        amount: order.amount_paise,
        currency: order.currency,
        order_id: order.razorpay_order_id,
        name: 'VYNTRIX CHAT',
        description: `Quotation ${quotation.number}`,
        handler: async (response: {
          razorpay_order_id: string
          razorpay_payment_id: string
          razorpay_signature: string
        }) => {
          try {
            await paymentsApi.verify({
              quotation_id: quotation.id,
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            })
            await queryClient.invalidateQueries({ queryKey: ['payment', quotation.id] })
          } catch (verifyErr) {
            setActionError(verifyErr)
          }
        },
        modal: {
          ondismiss: async () => {
            try {
              await paymentsApi.markCancelled(quotation.id, order.razorpay_order_id)
              await queryClient.invalidateQueries({ queryKey: ['payment', quotation.id] })
            } catch {
              // ignore dismiss tracking error
            }
          },
        },
      })
      rzp.open()
    } catch (err) {
      setActionError(err)
    } finally {
      setBusy(false)
    }
  }

  const record = paymentQuery.data
  const status = record?.status ?? quotation.payment_status ?? 'PENDING'

  return (
    <div className="rounded-2xl border border-[#202020] bg-[#000000] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#202020] bg-[#111111] text-[#F2F2ED]">
            <CreditCard className="h-4 w-4" />
          </span>
          <div>
            <p className="text-sm font-semibold text-[#F2F2ED]">Payment status</p>
            <p className="text-xs text-[#898989]">
              Total payable: <span className="font-mono-num text-[#F2F2ED]">{formatPrice(quotation.total, quotation.currency)}</span> · Server-verified via Razorpay
            </p>
          </div>
        </div>
        <StatusPill value={endpointUnavailable ? 'PENDING' : status} />
      </div>

      {endpointUnavailable ? (
        <p className="mt-3 flex items-center gap-2 text-xs text-[#898989]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#F2F2ED]" />
          Razorpay payment verification endpoints are ready on the frontend and awaiting backend activation (`/api/v1/payments/*`).
        </p>
      ) : (
        <>
          {paymentQuery.error && <div className="mt-3"><ErrorNotice error={paymentQuery.error} retry={() => paymentQuery.refetch()} /></div>}
          {actionError && <div className="mt-3"><ErrorNotice error={actionError} /></div>}
          {record?.message && <p className="mt-2.5 text-xs text-[#898989]">{record.message}</p>}
          {record?.refund_status && (
            <p className="mt-1 text-xs text-[#F2F2ED]">Refund status: {record.refund_status}</p>
          )}
          {canPay && status !== 'SUCCEEDED' && status !== 'VERIFICATION_PENDING' && (
            <div className="mt-3">
              <Button variant="primary" size="sm" onClick={initiatePayment} loading={busy}>
                Pay via Razorpay
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
