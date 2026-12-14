import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import sharp from 'sharp'
import { GET, POST } from '@/app/api/profile/avatar/route'

const m = vi.hoisted(() => ({
  user: vi.fn(), access: vi.fn(), entitlement: vi.fn(), profile: vi.fn(), update: vi.fn(),
  download: vi.fn(), upload: vi.fn(), bucket: vi.fn(),
}))
vi.mock('@/lib/supabase/server', () => ({ getUser: m.user }))
vi.mock('@/lib/subscription/entitlements', () => ({
  assertTrainerClientAccess: m.access, getUserEntitlement: m.entitlement,
}))
vi.mock('@/lib/prisma', () => ({ prisma: { profile: { findUnique: m.profile, update: m.update } } }))
vi.mock('@/lib/supabase/admin', () => ({
  getSupabaseAdmin: () => ({ storage: {
    getBucket: m.bucket, from: () => ({ download: m.download, upload: m.upload }),
  } }),
}))
const request = () => new NextRequest('https://example.test/api/profile/avatar?owner=alice')
const legacy = 'https://storage.test/storage/v1/object/public/avatars/alice/avatar.jpg?t=123'

describe('private avatars', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://storage.test')
    m.user.mockResolvedValue({ id: 'alice' })
    m.profile.mockResolvedValue({ avatarUrl: legacy })
    m.download.mockResolvedValue({ data: new Blob(['photo'], { type: 'image/jpeg' }) })
  })
  it('requires authentication', async () => {
    m.user.mockResolvedValue(null)
    expect((await GET(request())).status).toBe(401)
    expect(m.download).not.toHaveBeenCalled()
  })
  it('serves an existing photo to its owner without shared caching', async () => {
    const response = await GET(request())
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toContain('no-store')
    expect(m.download).toHaveBeenCalledWith('alice/avatar.jpg')
  })
  it('rejects another account’s stored path', async () => {
    m.profile.mockResolvedValue({ avatarUrl: legacy.replace('alice','bob') })
    expect((await GET(request())).status).toBe(404)
    expect(m.download).not.toHaveBeenCalled()
  })
  it('requires an active relationship and trainer subscription', async () => {
    m.user.mockResolvedValue({ id: 'bob' })
    m.entitlement.mockResolvedValueOnce({ isTrainer: false }).mockResolvedValue({ isTrainer: true })
    expect((await GET(request())).status).toBe(403)
    m.access.mockRejectedValueOnce(new Error('revoked'))
    expect((await GET(request())).status).toBe(403)
    expect(m.download).not.toHaveBeenCalled()
    expect((await GET(request())).status).toBe(200)
    expect(m.access).toHaveBeenCalledWith('bob','alice')
  })
  it('only uploads re-encoded images to private storage', async () => {
    const bytes = await sharp({ create: { width: 2, height: 2, channels: 3, background: 'green' } }).png().toBuffer()
    const submit = () => {
      const body = new FormData()
      body.set('file', new Blob([new Uint8Array(bytes)], { type: 'image/png' }), 'avatar.png')
      return POST(new NextRequest('https://example.test/api/profile/avatar', { method: 'POST', body }))
    }
    m.bucket.mockResolvedValueOnce({ data: { public: true } }).mockResolvedValue({ data: { public: false } })
    expect((await submit()).status).toBe(503)
    expect(m.upload).not.toHaveBeenCalled()
    m.upload.mockResolvedValue({ error: null })
    expect((await submit()).status).toBe(200)
    expect(m.upload.mock.calls[0][0]).toBe('alice/avatar.webp')
    expect((await sharp(m.upload.mock.calls[0][1]).metadata()).format).toBe('webp')
  })
})
