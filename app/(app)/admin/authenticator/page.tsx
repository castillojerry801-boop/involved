import { redirect } from 'next/navigation'
import { getUser } from '@/lib/supabase/server'
import { isAdmin, isVerifiedAdmin } from '@/lib/admin/auth'
import AuthenticatorManager from './AuthenticatorManager'

export default async function AuthenticatorPage() {
  const user = await getUser()
  if (!user || !isAdmin(user.id)) redirect('/')
  if (!(await isVerifiedAdmin(user.id))) redirect('/admin-verify')
  return <AuthenticatorManager email={user.email ?? 'Your signed-in account'} />
}
