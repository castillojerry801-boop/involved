import 'server-only'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'

export const HIDDEN_WORKOUT_PAGE_SIZE = 20
const MAX_TAKE = 50
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type HiddenWorkoutCursor = { id: string; completedAt: Date | null }

export function parseHiddenWorkoutTake(raw: string | null): number | null {
  if (raw === null) return HIDDEN_WORKOUT_PAGE_SIZE
  if (!/^\d+$/.test(raw)) return null
  const value = Number(raw)
  return Number.isSafeInteger(value) && value >= 1 ? Math.min(value, MAX_TAKE) : null
}

// Include the sort keys, not just the row ID. An anchor must remain usable
// after that workout is restored or permanently deleted.
function encodeCursor(row: { id: string; completedAt: Date | null }): string {
  return `${row.completedAt?.toISOString() ?? 'null'}~${row.id}`
}

export function parseHiddenWorkoutCursor(raw: string): HiddenWorkoutCursor | null {
  if (raw.length > 100) return null
  const parts = raw.split('~')
  if (parts.length !== 2 || !UUID.test(parts[1])) return null
  const [timestamp, id] = parts
  if (timestamp === 'null') return { id, completedAt: null }
  const completedAt = new Date(timestamp)
  if (!Number.isFinite(completedAt.getTime()) || completedAt.toISOString() !== timestamp) return null
  return { id, completedAt }
}

export async function getHiddenWorkoutPage(
  userId: string,
  take = HIDDEN_WORKOUT_PAGE_SIZE,
  cursor: HiddenWorkoutCursor | null = null,
) {
  // Match DESC completedAt, NULLS LAST, then DESC id. No cursor-row lookup
  // is required; every query is independently scoped to this signed-in user.
  const after: Prisma.WorkoutWhereInput = !cursor ? {} : cursor.completedAt === null
    ? { completedAt: null, id: { lt: cursor.id } }
    : {
        OR: [
          { completedAt: { lt: cursor.completedAt } },
          { completedAt: cursor.completedAt, id: { lt: cursor.id } },
          { completedAt: null },
        ],
      }

  const rows = await prisma.workout.findMany({
    where: { userId, status: 'completed', hiddenFromRecent: true, ...after },
    orderBy: [{ completedAt: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
    take: take + 1,
    select: {
      id: true,
      title: true,
      completedAt: true,
      startedAt: true,
      durationSeconds: true,
      _count: { select: { exercises: true } },
    },
  })

  const page = rows.slice(0, take)
  return {
    workouts: page.map(w => ({
      id: w.id,
      title: w.title,
      completedAt: w.completedAt?.toISOString() ?? null,
      startedAt: w.startedAt?.toISOString() ?? null,
      durationSeconds: w.durationSeconds,
      exerciseCount: w._count.exercises,
    })),
    nextCursor: rows.length > take ? encodeCursor(page[page.length - 1]) : null,
  }
}
