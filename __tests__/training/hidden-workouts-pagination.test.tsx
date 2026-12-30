import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { renderToStaticMarkup } from 'react-dom/server'
import { GET } from '@/app/api/workouts/hidden/route'
import { HiddenWorkoutList } from '@/components/training/HiddenWorkoutList'

const f = vi.hoisted(() => ({ auth: vi.fn(), find: vi.fn() }))
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getUser: f.auth } }) }))
vi.mock('@/lib/prisma', () => ({ prisma: { workout: { findMany: f.find } } }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const row = (n: number, completedAt: Date | null = new Date('2026-12-29T10:00:00.000Z')) => ({
  id: id(n), title: 'Leg day', completedAt, startedAt: null, durationSeconds: 3600,
  _count: { exercises: 8 }, userId: 'owner', status: 'completed', hiddenFromRecent: true,
})
const request = (qs = '') => new NextRequest('http://localhost/api/workouts/hidden' + qs)
beforeEach(() => {
  vi.resetAllMocks()
  f.auth.mockResolvedValue({ data: { user: { id: 'owner' } } })
  f.find.mockResolvedValue([])
})

describe('hidden workouts pagination', () => {
  it('rejects unauthenticated calls without querying', async () => {
    f.auth.mockResolvedValue({ data: { user: null } })
    expect((await GET(request())).status).toBe(401)
    expect(f.find).not.toHaveBeenCalled()
  })

  it('filters to the owner and completed hidden workouts and caps page size', async () => {
    const res = await GET(request('?take=999'))
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('private, no-store')
    expect(f.find).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'owner', status: 'completed', hiddenFromRecent: true },
      orderBy: [{ completedAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
      take: 51,
    }))
  })

  it.each(['oops', '', '0', '-1', '2.5', '10junk', '999999999999999999999'])(
    'rejects invalid page size %j before reaching Prisma',
    async take => {
      expect((await GET(request('?take=' + encodeURIComponent(take)))).status).toBe(400)
      expect(f.find).not.toHaveBeenCalled()
    },
  )

  it.each(['', 'not-a-cursor', 'null~bad-id', 'no-date~' + id(1), '2026-02-30T10:00:00.000Z~' + id(1)])(
    'rejects malformed cursor %j',
    async cursor => {
      expect((await GET(request('?cursor=' + encodeURIComponent(cursor)))).status).toBe(400)
      expect(f.find).not.toHaveBeenCalled()
    },
  )

  it('returns actual counts and a cursor that does not depend on the anchor row', async () => {
    f.find.mockResolvedValueOnce([row(3), row(2), row(1)]).mockResolvedValueOnce([row(1)])
    const first = await (await GET(request('?take=2'))).json()
    expect(first.workouts).toEqual([
      expect.objectContaining({ id: id(3), exerciseCount: 8 }),
      expect.objectContaining({ id: id(2), exerciseCount: 8 }),
    ])
    expect(first.nextCursor).toBe('2026-12-29T10:00:00.000Z~' + id(2))

    // The anchor was deleted; the next query depends only on its sort keys.
    const next = await (await GET(request('?take=2&cursor=' + encodeURIComponent(first.nextCursor)))).json()
    expect(next.workouts).toEqual([expect.objectContaining({ id: id(1) })])
    expect(next.nextCursor).toBeNull()
    const query = f.find.mock.calls[1][0]
    expect(query).not.toHaveProperty('cursor')
    expect(query).not.toHaveProperty('skip')
    expect(query.where).toMatchObject({
      userId: 'owner', status: 'completed', hiddenFromRecent: true,
      OR: [
        { completedAt: { lt: new Date('2026-12-29T10:00:00.000Z') } },
        { completedAt: new Date('2026-12-29T10:00:00.000Z'), id: { lt: id(2) } },
        { completedAt: null },
      ],
    })
  })

  it('handles a null completion date without skipping older null-date rows', async () => {
    f.find.mockResolvedValue([row(3, null), row(2, null)])
    const res = await GET(request('?take=1&cursor=' + encodeURIComponent('null~' + id(4))))
    expect(res.status).toBe(200)
    expect((await res.json()).nextCursor).toBe('null~' + id(3))
    expect(f.find).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'owner', status: 'completed', hiddenFromRecent: true, completedAt: null, id: { lt: id(4) } },
    }))
  })

  it('continues past 100 records across tied timestamps with the last row of each page removed', async () => {
    // Fake the backing query against a mutable fixture, including another user's
    // row and a visible workout. This tests pagination logic, not PostgreSQL itself.
    let rows = [...Array.from({ length: 125 }, (_, i) => row(i + 1)),
      { ...row(126), userId: 'other' }, { ...row(127), hiddenFromRecent: false }]
    f.find.mockImplementation(async ({ where, take }) => {
      const bound = where.OR?.[1]?.id.lt as string | undefined
      return rows.filter(w => w.userId === where.userId && w.hiddenFromRecent === where.hiddenFromRecent &&
        w.status === where.status && (!bound || w.id < bound))
        .sort((a, b) => b.id.localeCompare(a.id)).slice(0, take)
    })
    let cursor: string | null = null
    const all: string[] = []
    do {
      const data = await (await GET(request('?take=20' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '')))).json()
      const pageIds: string[] = data.workouts.map((w: { id: string }) => w.id)
      all.push(...pageIds)
      cursor = data.nextCursor
      rows = rows.filter(w => w.id !== pageIds.at(-1))
    } while (cursor)
    expect(all).toEqual(Array.from({ length: 125 }, (_, i) => id(125 - i)))
  })
})

describe('hidden workouts empty page', () => {
  it('still renders Load more when all loaded rows were removed but a cursor remains', () => {
    const html = renderToStaticMarkup(<HiddenWorkoutList initialWorkouts={[]} initialNextCursor={'null~' + id(1)} />)
    expect(html).toContain('Load more')
    expect(html).toContain('More hidden workouts are available')
    expect(html).not.toContain('No hidden workouts')
  })

  it('shows the true empty state when there are no loaded or remaining rows', () => {
    const html = renderToStaticMarkup(<HiddenWorkoutList initialWorkouts={[]} initialNextCursor={null} />)
    expect(html).toContain('No hidden workouts')
    expect(html).not.toContain('Load more')
  })
})
