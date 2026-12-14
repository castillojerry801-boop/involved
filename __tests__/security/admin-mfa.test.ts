import { afterEach, expect, it, vi } from 'vitest'
import { isVerifiedAdmin } from '@/lib/admin/auth'
const claims = vi.hoisted(() => vi.fn())
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getClaims: claims } }) }))
afterEach(() => { vi.unstubAllEnvs(); claims.mockReset() })

it.each([
  ['admin', 'admin', 'aal2', true],
  ['ordinary', 'ordinary', 'aal2', false],
  ['admin', 'admin', 'aal1', false],
  ['admin', 'another', 'aal2', false],
])('verifies account %s against %s at %s', async (id, sub, aal, expected) => {
  vi.stubEnv('ADMIN_USER_IDS','admin')
  claims.mockResolvedValue({ data: { claims: { sub, aal } } })
  expect(await isVerifiedAdmin(String(id))).toBe(expected)
})

it('denies access when verification fails', async () => {
  vi.stubEnv('ADMIN_USER_IDS','admin')
  claims.mockRejectedValue(new Error('Unavailable'))
  expect(await isVerifiedAdmin('admin')).toBe(false)
})
