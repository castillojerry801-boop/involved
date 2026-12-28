import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getUser } from '@/lib/supabase/server'
import { PageHeader } from '@/components/layout/PageHeader'
import { PartnerPlacement } from '@/components/partners/PartnerPlacement'

export const metadata: Metadata = { title: 'Partner Perks' }

export default async function PartnerPerksPage() {
  if (!(await getUser())) redirect('/login')
  return (
    <div className="mx-auto max-w-2xl px-4 py-6 md:px-8">
      <PageHeader title="Partner Perks" />
      <PartnerPlacement placement="perks" />
    </div>
  )
}
