import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { zodResolver } from '@hookform/resolvers/zod'
import { Shield, UserCircle2 } from 'lucide-react'
import { authApi } from '../../api/auth.api'
import type { Account } from '../../api/client'
import { useToast } from '../../hooks/useToast'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card, CardBody, CardHeader } from '../../components/ui/Card'
import { Field, Input } from '../../components/ui/Input'
import { PageHeader } from '../../components/ui/PageHeader'
import { ErrorNotice } from '../../components/ui/States'

const profileSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').max(120),
  phone: z.string().max(40).optional(),
})

export function ProfilePage({
  account,
  onUpdated,
}: {
  account: Account
  onUpdated: (account: Account) => void
}) {
  const { push } = useToast()
  const [error, setError] = useState<unknown>()
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof profileSchema>>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      name: account.name,
      phone: account.phone ?? '',
    },
  })

  const onSubmit = handleSubmit(async (values) => {
    setError(undefined)
    try {
      const updated = await authApi.updateProfile({
        name: values.name,
        phone: values.phone?.trim() || null,
      })
      onUpdated(updated)
      push({ variant: 'success', title: 'Profile updated', description: 'Your account details were saved.' })
    } catch (err) {
      setError(err)
    }
  })

  return (
    <div className="space-y-6">
      <PageHeader
        title="Your Profile"
        description="Manage your identity, role access, and contact preferences."
        badge={<Badge tone="accent">{account.role.toUpperCase()}</Badge>}
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Account details" icon={<UserCircle2 className="h-4 w-4" />} />
          <CardBody>
            <form onSubmit={onSubmit} className="grid gap-4">
              <Field label="Full name" error={errors.name?.message}>
                <Input {...register('name')} />
              </Field>
              <Field label="Email address" hint="Managed by account security">
                <Input value={account.email ?? '—'} disabled />
              </Field>
              <Field label="Phone number" hint="Optional" error={errors.phone?.message}>
                <Input placeholder="+91 98XXXXXXXX" {...register('phone')} />
              </Field>
              <ErrorNotice error={error} />
              <div className="flex justify-end">
                <Button type="submit" variant="primary" loading={isSubmitting}>
                  Save profile
                </Button>
              </div>
            </form>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Session & Permissions" icon={<Shield className="h-4 w-4" />} />
          <CardBody className="space-y-4 text-sm">
            <div>
              <p className="text-xs text-[#898989]">Account ID</p>
              <p className="font-mono-num mt-0.5 font-medium text-[#F2F2ED]">#{account.id}</p>
            </div>
            <div>
              <p className="text-xs text-[#898989]">Role</p>
              <p className="mt-0.5 capitalize font-medium text-[#F2F2ED]">{account.role}</p>
            </div>
            {account.business_id !== null && (
              <div>
                <p className="text-xs text-[#898989]">Workspace Tenant</p>
                <p className="font-mono-num mt-0.5 font-medium text-[#F2F2ED]">Business #{account.business_id}</p>
              </div>
            )}
            {account.permissions && account.permissions.length > 0 && (
              <div>
                <p className="mb-1.5 text-xs text-[#898989]">Granted permissions</p>
                <div className="flex flex-wrap gap-1.5">
                  {account.permissions.map((perm) => (
                    <Badge key={perm} tone="neutral">
                      {perm}
                    </Badge>
                  ))}
                </div>
              </div>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  )
}
