/**
 * Tests for:
 *   GET /api/training/exercises/ymove   — YMove catalog search endpoint
 *   GET /api/training/exercises/[exerciseId]/media — native YMove media bypass
 *
 * All tests are read-only: no Prisma writes, no DB mutations.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))

// ── Feature flag ──────────────────────────────────────────────────────────────

let _catalogEnabled = true

vi.mock('@/lib/exercises/identity', async (importOriginal) => {
  const real = await importOriginal<typeof import('../lib/exercises/identity')>()
  return { ...real }
})

// ── Prisma mock ───────────────────────────────────────────────────────────────

const MOCK_ROWS = [
  {
    ymoveId:           'aaaa0000-0000-0000-0000-000000000001',
    name:              'Barbell Back Squat',
    equipment:         'Barbell',
    category:          'Legs',
    primaryMuscleGroup: 'Quadriceps',
    thumbnailMediaId:  'thumb-001',
    hasVideo:          true,
  },
  {
    ymoveId:           'aaaa0000-0000-0000-0000-000000000002',
    name:              'Dumbbell Bicep Curl',
    equipment:         'Dumbbell',
    category:          'Arms - Biceps',
    primaryMuscleGroup: 'Biceps',
    thumbnailMediaId:  'thumb-002',
    hasVideo:          false,
  },
  {
    ymoveId:           'aaaa0000-0000-0000-0000-000000000003',
    name:              'Pull-Up',
    equipment:         'Bodyweight',
    category:          'Pull',
    primaryMuscleGroup: 'Latissimus Dorsi',
    thumbnailMediaId:  null,
    hasVideo:          true,
  },
]

let _findManyResult = MOCK_ROWS
let _countResult    = MOCK_ROWS.length
const { captureWhere } = vi.hoisted(()=>({captureWhere:vi.fn()}))

vi.mock('@/lib/prisma', () => ({
  prisma: {
    ymoveExerciseCatalog: {
      findMany:   (args:unknown) => { captureWhere(args); return Promise.resolve(_findManyResult) },
      count:      () => Promise.resolve(_countResult),
      findUnique: ({ where }: { where: { ymoveId: string } }) =>
        Promise.resolve(MOCK_ROWS.find(r => r.ymoveId === where.ymoveId) ?? null),
    },
  },
}))

// ── ExerciseDB mock (for media route legacy path) ─────────────────────────────

vi.mock('@/lib/exercises', () => ({
  getExerciseById: (id: string) => id === '0025' ? { id: '0025', name: 'Bench Press' } : undefined,
  getGifUrl:       (id: string) => `/exercises/${id}.gif`,
}))

vi.mock('@/lib/ymove/mapping', () => ({
  getYmoveExerciseId: () => Promise.resolve(null),
}))

vi.mock('@/lib/ymove/client', () => ({
  getYmoveById:       () => Promise.resolve(null),
  isTrustedThumbnailUrl: () => false,
}))

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeRequest(path: string, params: Record<string, string> = {}) {
  const url = new URL(`http://localhost${path}`)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  const { NextRequest } = require('next/server')
  return new NextRequest(url)
}

beforeEach(() => {
  _findManyResult = MOCK_ROWS
  _countResult    = MOCK_ROWS.length
  _catalogEnabled = true
  vi.stubEnv('YMOVE_CATALOG_ENABLED', 'true')
})

// ── Catalog endpoint — feature flag ──────────────────────────────────────────

describe('GET /api/training/exercises/ymove — feature flag', () => {
  it('returns 404 when YMOVE_CATALOG_ENABLED is not set', async () => {
    vi.stubEnv('YMOVE_CATALOG_ENABLED', '')
    const { GET } = await import('../app/api/training/exercises/ymove/route')
    const res = await GET(makeRequest('/api/training/exercises/ymove'))
    expect(res.status).toBe(404)
    const body = await res.json() as { error: string }
    expect(typeof body.error).toBe('string')
  })

  it('returns 404 when YMOVE_CATALOG_ENABLED is false', async () => {
    vi.stubEnv('YMOVE_CATALOG_ENABLED', 'false')
    const { GET } = await import('../app/api/training/exercises/ymove/route')
    const res = await GET(makeRequest('/api/training/exercises/ymove'))
    expect(res.status).toBe(404)
  })

  it('returns 200 when YMOVE_CATALOG_ENABLED is true', async () => {
    vi.stubEnv('YMOVE_CATALOG_ENABLED', 'true')
    const { GET } = await import('../app/api/training/exercises/ymove/route')
    const res = await GET(makeRequest('/api/training/exercises/ymove'))
    expect(res.status).toBe(200)
  })
})

// ── Catalog endpoint — response shape ────────────────────────────────────────

describe('GET /api/training/exercises/ymove — response shape', () => {
  beforeEach(() => vi.stubEnv('YMOVE_CATALOG_ENABLED', 'true'))

  it('returns provider-prefixed and stable first-party IDs', async () => {
    const { GET } = await import('../app/api/training/exercises/ymove/route')
    const res  = await GET(makeRequest('/api/training/exercises/ymove'))
    const body = await res.json() as { items: Array<{ id: string; source: string }> }
    expect(Array.isArray(body.items)).toBe(true)
    expect(body.items.some(item => item.source === 'ymove')).toBe(true)
    expect(body.items.some(item => item.source === 'involved')).toBe(true)
    for (const item of body.items) {
      expect(item.id).toMatch(item.source === 'ymove' ? /^ymv:[0-9a-f-]{36}$/ : /^inv_agility_[a-z0-9_]+$/)
    }
  })

  it('items include expected ExerciseMeta-compatible fields', async () => {
    const { GET } = await import('../app/api/training/exercises/ymove/route')
    const res  = await GET(makeRequest('/api/training/exercises/ymove'))
    const body = await res.json() as { items: Array<Record<string, unknown>> }
    for (const item of body.items) {
      expect(typeof item.id).toBe('string')
      expect(typeof item.name).toBe('string')
      expect(typeof item.bodyPart).toBe('string')
      expect(typeof item.equipment).toBe('string')
      expect(typeof item.target).toBe('string')
      expect(['ymove', 'involved']).toContain(item.source)
    }
  })

  it('includes classification metadata', async () => {
    const { GET } = await import('../app/api/training/exercises/ymove/route')
    const res  = await GET(makeRequest('/api/training/exercises/ymove'))
    const body = await res.json() as { items: Array<Record<string, unknown>> }
    for (const item of body.items) {
      expect(typeof item.movementFamilyId === 'string' || item.movementFamilyId === null).toBe(true)
      expect(Array.isArray(item.variations)).toBe(true)
      expect(typeof item.classification).toBe('object')
    }
  })

  it('includes pagination metadata', async () => {
    const { GET } = await import('../app/api/training/exercises/ymove/route')
    const res  = await GET(makeRequest('/api/training/exercises/ymove'))
    const body = await res.json() as Record<string, unknown>
    expect(typeof body.total).toBe('number')
    expect(typeof body.page).toBe('number')
    expect(typeof body.limit).toBe('number')
    expect(typeof body.pages).toBe('number')
  })

  it('never returns raw ymove credentials or full authenticated URLs', async () => {
    const { GET } = await import('../app/api/training/exercises/ymove/route')
    const res  = await GET(makeRequest('/api/training/exercises/ymove'))
    const text = await res.text()
    for (const pattern of ['api_key', 'apiKey', 'x-api-key', 'Authorization']) {
      expect(text.toLowerCase()).not.toContain(pattern.toLowerCase())
    }
  })
})

// ── Catalog endpoint — pagination limits ─────────────────────────────────────

describe('GET /api/training/exercises/ymove — pagination limits', () => {
  beforeEach(() => vi.stubEnv('YMOVE_CATALOG_ENABLED', 'true'))

  it('clamps limit to MAX_LIMIT (100)', async () => {
    const { GET } = await import('../app/api/training/exercises/ymove/route')
    const res  = await GET(makeRequest('/api/training/exercises/ymove', { limit: '9999' }))
    const body = await res.json() as { limit: number }
    expect(body.limit).toBeLessThanOrEqual(100)
  })

  it('uses page=1 as default', async () => {
    const { GET } = await import('../app/api/training/exercises/ymove/route')
    const res  = await GET(makeRequest('/api/training/exercises/ymove'))
    const body = await res.json() as { page: number }
    expect(body.page).toBe(1)
  })
})

// ── Catalog endpoint — read-only contract ────────────────────────────────────

describe('GET /api/training/exercises/ymove — read-only', () => {
  it('route module exports only GET', async () => {
    const mod = await import('../app/api/training/exercises/ymove/route') as Record<string, unknown>
    expect(typeof mod.GET).toBe('function')
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(mod[method]).toBeUndefined()
    }
  })
})

// ── Media route — native YMove bypass ────────────────────────────────────────

describe('GET .../media — native YMove bypass', () => {
  async function getMedia(exerciseId: string, video = false) {
    const { GET } = await import(`../app/api/training/exercises/[exerciseId]/media/route`)
    return GET(
      makeRequest(`/api/training/exercises/${exerciseId}/media`, video ? { video: 'true' } : {}),
      { params: Promise.resolve({ exerciseId }) },
    )
  }

  it('resolves a ymv: ID from the catalog without ExerciseDB lookup', async () => {
    const ymvId = 'ymv:aaaa0000-0000-0000-0000-000000000001'
    const res  = await getMedia(ymvId)
    expect(res.status).toBe(200)
    const body = await res.json() as Record<string, unknown>
    expect(body.source).toBe('ymove')
    expect(body.ymoveId).toBe('aaaa0000-0000-0000-0000-000000000001')
    expect(body.thumbnailMediaId).toBe('thumb-001')
    expect(body.fallbackGifUrl).toBeNull()
  })

  it('returns 404 for a ymv: ID not in the catalog', async () => {
    const ymvId = 'ymv:ffff0000-0000-0000-0000-000000000099'
    const res  = await getMedia(ymvId)
    expect(res.status).toBe(404)
  })

  it('returns thumbnailMediaId null when catalog row has no thumbnail', async () => {
    const ymvId = 'ymv:aaaa0000-0000-0000-0000-000000000003'
    const res  = await getMedia(ymvId)
    const body = await res.json() as Record<string, unknown>
    expect(body.thumbnailMediaId).toBeNull()
  })

  it('still resolves legacy ExerciseDB IDs (backward compatibility)', async () => {
    const res  = await getMedia('0025')
    expect(res.status).toBe(200)
    const body = await res.json() as Record<string, unknown>
    expect(body.source).toBe('exercisedb')
  })

  it('returns 404 for ExerciseDB IDs not in data/exercises.json', async () => {
    const res  = await getMedia('9999')
    expect(res.status).toBe(404)
  })
})

it('searches aliases in YMove without bypassing curation or equipment filters',async()=>{
  const { GET } = await import('../app/api/training/exercises/ymove/route')
  const res=await GET(makeRequest('/api/training/exercises/ymove',{q:'Isolation Curls',equipment:'dumbbell'}))
  expect(res.status).toBe(200)
  expect(captureWhere).toHaveBeenLastCalledWith(expect.objectContaining({where:expect.objectContaining({
    NOT:{curationStatus:'duplicate'},
    equipment:{equals:'dumbbell',mode:'insensitive'},
    OR:expect.arrayContaining([{name:{contains:'Concentration Curl',mode:'insensitive'}}]),
  })}))
})

describe('first-party athletic catalog integration', () => {
  it('returns ladder drills even when YMove contains none, with correct source and total', async () => {
    _findManyResult = []
    _countResult = 0
    const { GET, _resetMovementCacheForTest } = await import('../app/api/training/exercises/ymove/route')
    _resetMovementCacheForTest()
    const res = await GET(makeRequest('/api/training/exercises/ymove', { q: 'ladder', movement: 'fam_agility', limit: '2' }))
    const body = await res.json()
    expect(body.items).toHaveLength(2)
    expect(body.total).toBeGreaterThanOrEqual(5)
    expect(body.pages).toBe(Math.ceil(body.total / 2))
    expect(body.items.every((e: {source: string; trackingType: string}) => e.source === 'involved' && e.trackingType === 'intervals')).toBe(true)
    const page2 = await (await GET(makeRequest('/api/training/exercises/ymove', { q: 'ladder', movement: 'fam_agility', limit: '2', page: '2' }))).json()
    expect(page2.items).toHaveLength(2)
    expect(page2.items.some((e: {id: string}) => body.items.some((first: {id: string}) => first.id === e.id))).toBe(false)
  })
  it('exposes exact Run as cardio despite upstream core classification', async () => {
    _findManyResult = [{...MOCK_ROWS[0], name:'Run', category:'Core', equipment:'Bodyweight', primaryMuscleGroup:'Core'}]
    _countResult = 1
    const { GET, _resetMovementCacheForTest } = await import('../app/api/training/exercises/ymove/route')
    _resetMovementCacheForTest()
    const body = await (await GET(makeRequest('/api/training/exercises/ymove', { q: 'run', movement: 'fam_running' }))).json()
    expect(body.items[0]).toMatchObject({name:'Run', bodyPart:'cardio', trackingType:'cardio', movementFamilyId:'fam_running'})
  })
})
