import { redirect } from 'next/navigation'
import { getUser } from '@/lib/supabase/server'
import { isAdmin, isVerifiedAdmin } from '@/lib/admin/auth'
import VerifyAdmin from './VerifyAdmin'

export default async function AdminVerification() {
  const user = await getUser()
  if (!user || !isAdmin(user.id)) redirect('/')
  if (await isVerifiedAdmin(user.id)) redirect('/admin')
  return <VerifyAdmin />
}
