import { beforeEach, describe, expect, it, vi } from 'vitest'
import sharp from 'sharp'
import { eventInput, promotionInput, safePartnerUrl } from '@/lib/partners/shared'

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(), verified: vi.fn(), queryRaw: vi.fn(), executeRaw: vi.fn(),
}))
vi.mock('@/lib/supabase/server', () => ({ getUser: mocks.getUser }))
vi.mock('@/lib/admin/auth', () => ({ isVerifiedAdmin: mocks.verified }))
vi.mock('@/lib/prisma', () => ({ prisma: { $queryRaw: mocks.queryRaw, $executeRaw: mocks.executeRaw } }))

import { GET as adminList, POST as adminSave, PATCH as adminPause } from '@/app/api/admin/partners/route'
import { GET as publicList, POST as publicEvent } from '@/app/api/partners/route'
import { normalizeArtwork } from '@/lib/partners/server'

const id = '004571c8-d6e1-48c7-9530-b13d377c1061'
const form = {
  id, name: 'Ambition Nutrition', headline: 'Fuel your ambition.', description: '',
  url: 'https://shopambitionnutrition.com/', buttonText: 'Shop now', discountCode: '',
  active: false, today: true, nutrition: true, perks: true,
}
const card = { id, name: form.name, headline: form.headline, description: '', url: form.url, buttonText: form.buttonText, discountCode: '', artwork: null }
const saved = { ...form, artwork: null, impressions: 0, clicks: 0 }
const request = (pathname: string, method = 'GET', body?: unknown, origin = 'https://www.involvedfit.com') =>
  new Request('https://www.involvedfit.com' + pathname, {
    method, headers: { 'Content-Type': 'application/json', Origin: origin },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

beforeEach(() => {
  vi.resetAllMocks()
  mocks.getUser.mockResolvedValue({ id: 'test-user' })
  mocks.verified.mockResolvedValue(true)
  mocks.queryRaw.mockResolvedValue([saved])
  mocks.executeRaw.mockResolvedValue(1)
})

describe('partner configuration', () => {
  it('accepts the verified Ambition shopping URL', () => {
    expect(safePartnerUrl('https://shopambitionnutrition.com')).toBe(form.url)
    expect(promotionInput.safeParse(form).success).toBe(true)
  })
  it.each(['javascript:alert(1)', 'data:text/html,hello', 'http://shopambitionnutrition.com', 'https://foo:secret@shopambitionnutrition.com', 'https://127.0.0.1', 'https://localhost', 'https://a.internal', 'https://a.com:8443', 'intent://shop'])('rejects unsafe/nonpublic URL %s', url => {
    expect(safePartnerUrl(url)).toBe(null)
    expect(promotionInput.safeParse({ ...form, url }).success).toBe(false)
  })
  it('requires at least one placement to publish, but allows drafts without placements', () => {
    const none = { ...form, today: false, nutrition: false, perks: false }
    expect(promotionInput.safeParse({ ...none, active: true }).success).toBe(false)
    expect(promotionInput.safeParse(none).success).toBe(true)
  })
  it('does not accept a caller-provided counter or user data', () => {
    expect(promotionInput.safeParse({ ...form, clicks: 100 }).success).toBe(false)
    expect(eventInput.safeParse({ id, placement: 'nutrition', event: 'click', userId: '123' }).success).toBe(false)
  })
  it('rejects vector/remote artwork, and re-encodes uploaded raster artwork', async () => {
    expect(promotionInput.safeParse({ ...form, artwork: 'https://outside.com/tracker.png' }).success).toBe(false)
    expect(promotionInput.safeParse({ ...form, artwork: 'data:image/svg+xml;base64,abcd' }).success).toBe(false)
    const png = await sharp({ create: { width: 120, height: 40, channels: 3, background: 'green' } }).png().toBuffer()
    const normalized = await normalizeArtwork('data:image/png;base64,' + png.toString('base64'))
    expect(normalized.startsWith('data:image/webp;base64,')).toBe(true)
    await expect(normalizeArtwork('data:image/png;base64,abcd')).rejects.toThrow()
    await expect(normalizeArtwork('data:image/jpeg;base64,' + png.toString('base64'))).rejects.toThrow()
  })
})

describe('admin routes', () => {
  it.each([null, { id: 'unverified' }])('denies users without verified admin MFA (%s)', async user => {
    mocks.getUser.mockResolvedValue(user)
    mocks.verified.mockResolvedValue(false)
    expect((await adminList()).status).toBe(403)
    expect((await adminSave(request('/api/admin/partners', 'POST', form))).status).toBe(403)
    expect((await adminPause(request('/api/admin/partners', 'PATCH', { id }))).status).toBe(403)
    expect(mocks.queryRaw).not.toHaveBeenCalled()
  })
  it('rejects cross-origin writes', async () => {
    expect((await adminSave(request('/api/admin/partners', 'POST', form, 'https://evil.invalid'))).status).toBe(400)
    expect((await adminPause(request('/api/admin/partners', 'PATCH', { id }, 'https://evil.invalid'))).status).toBe(400)
    expect(mocks.queryRaw).not.toHaveBeenCalled()
  })
  it('rejects invalid updates before touching the database', async () => {
    expect((await adminSave(request('/api/admin/partners', 'POST', { ...form, url: 'javascript:alert(1)' }))).status).toBe(400)
    expect(mocks.queryRaw).not.toHaveBeenCalled()
  })
  it('saves and lists verified-admin edits with no-store responses', async () => {
    const response = await adminSave(request('/api/admin/partners', 'POST', form))
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toContain('no-store')
    expect((await response.json()).partner).toEqual(saved)
    expect((await adminList()).status).toBe(200)
    expect(mocks.queryRaw).toHaveBeenCalledTimes(2)
  })
  it('can pause immediately without editing other fields', async () => {
    const response = await adminPause(request('/api/admin/partners', 'PATCH', { id }))
    expect(response.status).toBe(200)
    const [fragment] = mocks.queryRaw.mock.calls[0]
    expect(Array.from(fragment).join(' ')).toContain('SET active = false')
  })
})

describe('signed-in banner and counters', () => {
  it('requires sign-in for reads and counting', async () => {
    mocks.getUser.mockResolvedValue(null)
    expect((await publicList(request('/api/partners?placement=today'))).status).toBe(401)
    expect((await publicEvent(request('/api/partners', 'POST', { id, placement: 'today', event: 'click' }))).status).toBe(401)
    expect(mocks.queryRaw).not.toHaveBeenCalled()
    expect(mocks.executeRaw).not.toHaveBeenCalled()
  })
  it('filters reads to active requested placements and returns only card fields', async () => {
    mocks.queryRaw.mockResolvedValue([card])
    const response = await publicList(request('/api/partners?placement=nutrition'))
    const json = await response.json()
    expect(response.status).toBe(200)
    expect(json.partners).toEqual([card])
    expect(json.partners[0]).not.toHaveProperty('clicks')
    const [fragment, columns, placement, limit] = mocks.queryRaw.mock.calls[0]
    expect(Array.from(fragment).join(' ')).toContain('WHERE active AND')
    expect(columns.sql).not.toContain('impressions')
    expect(placement.sql).toBe('nutrition')
    expect(limit).toBe(1)
  })
  it('returns an empty list if no partner is published', async () => {
    mocks.queryRaw.mockResolvedValue([])
    const response = await publicList(request('/api/partners?placement=today'))
    expect(await response.json()).toEqual({ partners: [] })
  })
  it('fails closed if loading config fails', async () => {
    mocks.queryRaw.mockRejectedValue(new Error('Database unavailable'))
    const response = await publicList(request('/api/partners?placement=nutrition'))
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ partners: [] })
  })
  it('rejects event and placement injection or unknown event fields', async () => {
    expect((await publicList(request('/api/partners?placement=training'))).status).toBe(400)
    expect((await publicEvent(request('/api/partners', 'POST', { id, placement: 'today', event: 'delete' }))).status).toBe(400)
    expect((await publicEvent(request('/api/partners', 'POST', { id, placement: 'today', event: 'click', account: 'x' }))).status).toBe(400)
    expect(mocks.executeRaw).not.toHaveBeenCalled()
  })
  it('counts events atomically only for a live promotion in the requested placement', async () => {
    expect((await publicEvent(request('/api/partners', 'POST', { id, placement: 'perks', event: 'click' }))).status).toBe(200)
    const [query, column, plusColumn, receivedId, placement] = mocks.executeRaw.mock.calls[0]
    expect(Array.from(query).join(' ')).toContain('WHERE id =')
    expect(Array.from(query).join(' ')).toContain('AND active AND')
    expect(column.sql).toBe('clicks')
    expect(plusColumn.sql).toBe('clicks')
    expect(receivedId).toBe(id)
    expect(placement.sql).toBe('perks')
  })
})
