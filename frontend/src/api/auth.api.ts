import { apiMutate, apiRequest } from './client'
import type { Account } from './client'

export interface LoginPayload {
  email: string
  password: string
}

export interface BusinessRegisterPayload {
  name: string
  email: string
  password: string
  currency: string
  business: {
    name: string
    business_type?: string | null
    location?: string
  }
}

export interface CustomerRegisterPayload {
  name: string
  email: string
  phone?: string | null
  password: string
}

export interface ProfileUpdatePayload {
  name: string
  phone?: string | null
}

export interface AuthOptions {
  demo_available: boolean
  customer_registration_available?: boolean
  password_reset_available?: boolean
}

export const authApi = {
  options: (signal?: AbortSignal) => apiRequest<AuthOptions>('/auth/options', { signal }),
  me: (signal?: AbortSignal) => apiRequest<Account>('/auth/me', { signal }),
  login: (payload: LoginPayload) => apiMutate<Account>('/auth/login', 'POST', payload),
  registerBusiness: (payload: BusinessRegisterPayload) => apiMutate<Account>('/auth/register', 'POST', payload),
  registerCustomer: (payload: CustomerRegisterPayload) =>
    apiMutate<Account>('/auth/register-customer', 'POST', payload),
  loginDemo: () => apiMutate<Account>('/auth/demo', 'POST'),
  logout: () => apiMutate<void>('/auth/logout', 'POST'),
  forgotPassword: (email: string) => apiMutate<{ message: string }>('/auth/forgot-password', 'POST', { email }),
  resetPassword: (payload: { token: string; password: string }) =>
    apiMutate<{ message: string }>('/auth/reset-password', 'POST', payload),
  updateProfile: (payload: ProfileUpdatePayload) => apiMutate<Account>('/auth/profile', 'PATCH', payload),
}
