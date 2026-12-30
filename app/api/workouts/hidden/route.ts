import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'

const MAX_TAKE = 50
const DEFAULT_TAKE = 20

export async function GET(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { searchParams } = req.nextUrl
  const cursor = searchParams.get('cursor') ?? undefined
  const take = Math.min(Math.max(1, parseInt(searchParams.get('take') ?? String(DEFAULT_TAKE))), MAX_TAKE)

  try {
    const rows = await prisma.workout.findMany({
      where: { userId: user.id, status: 'completed', hiddenFromRecent: true },
      orderBy: [{ completedAt: 'desc' }, { id: 'desc' }],
      take: take + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        title: true,
        completedAt: true,
        startedAt: true,
        durationSeconds: true,
        _count: { select: { exercises: true } },
      },
    })

    const hasMore = rows.length > take
    const page = rows.slice(0, take)

    return Response.json({
      workouts: page.map(w => ({
        id: w.id,
        title: w.title,
        completedAt: w.completedAt?.toISOString() ?? null,
        startedAt: w.startedAt?.toISOString() ?? null,
        durationSeconds: w.durationSeconds,
        exerciseCount: w._count.exercises,
      })),
      nextCursor: hasMore ? page[page.length - 1].id : null,
    })
  } catch {
    return Response.json({ error: 'Failed to load hidden workouts' }, { status: 500 })
  }
}
