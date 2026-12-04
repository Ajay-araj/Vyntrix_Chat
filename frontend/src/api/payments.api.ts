import { apiMutate, apiRequest } from './client'
import type { PaymentStatus } from './client'

export interface PaymentOrderResponse {
  payment_id: string
  razorpay_order_id: string
  razorpay_key_id: string
  amount_paise: number
  currency: string
  status: PaymentStatus
  quotation_id: number
}

export interface PaymentVerificationPayload {
  quotation_id: number
  razorpay_order_id: string
  razorpay_payment_id: string
  razorpay_signature: string
}

export interface PaymentRecord {
  id: string
  quotation_id: number
  status: PaymentStatus
  amount: string
  currency: string
  razorpay_order_id?: string | null
  razorpay_payment_id?: string | null
  refund_status?: string | null
  updated_at: string
  message?: string | null
}

export const paymentsApi = {
  getByQuotation: (quotationId: number | string, signal?: AbortSignal) =>
    apiRequest<PaymentRecord>(`/payments/quotations/${quotationId}`, { signal }),
  createOrder: (quotationId: number | string) =>
    apiMutate<PaymentOrderResponse>('/payments/razorpay/order', 'POST', { quotation_id: Number(quotationId) }),
  verify: (payload: PaymentVerificationPayload) =>
    apiMutate<PaymentRecord>('/payments/razorpay/verify', 'POST', payload),
  markCancelled: (quotationId: number | string, orderId: string) =>
    apiMutate<PaymentRecord>('/payments/razorpay/cancel', 'POST', {
      quotation_id: Number(quotationId),
      razorpay_order_id: orderId,
    }),
}
