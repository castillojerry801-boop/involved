import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { assertTrainerClientAccess } from '@/lib/subscription/entitlements'
import { getExerciseById } from '@/lib/exercises'
import { prefetchYmvMeta } from '@/lib/ymove/resolver'

type Params = { params: Promise<{ clientId: string }> }

export async function GET(req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { clientId } = await params

  try {
    await assertTrainerClientAccess(user.id, clientId)
  } catch {
    return Response.json({ error: 'Forbidden' }, { status: 403 })
  }

  const month = new URL(req.url).searchParams.get('month')
  if (!month || !/^\d{4}-\d{2}$/.test(month))
    return Response.json({ error: 'month param required (YYYY-MM)' }, { status: 400 })

  const [y, m] = month.split('-').map(Number)
  if (m < 1 || m > 12) return Response.json({ error: 'Invalid month' }, { status: 400 })

  const start = new Date(Date.UTC(y, m - 1, 1))
  const end   = new Date(Date.UTC(y, m, 1))

  const workouts = await prisma.workout.findMany({
    where: { userId: clientId, scheduledDate: { gte: start, lt: end } },
    orderBy: { scheduledDate: 'asc' },
    include: {
      exercises: {
        orderBy: { order: 'asc' },
        include: {
          sets: {
            orderBy: { setNumber: 'asc' },
            select: {
              setNumber: true, setType: true,
              targetRepsMin: true, targetRepsMax: true,
              targetWeightKg: true, targetDurationSeconds: true, targetDistanceM: true,
            },
          },
        },
      },
    },
  })

  const exerciseIds = [...new Set(workouts.flatMap(w => w.exercises.map(e => e.exerciseId)))]
  const ymvMeta = exerciseIds.length ? await prefetchYmvMeta(exerciseIds, prisma) : new Map()

  return Response.json({
    workouts: workouts.map(w => ({
      id: w.id,
      title: w.title,
      status: w.status,
      scheduledDate: w.scheduledDate!.toISOString().slice(0, 10),
      completedAt: w.completedAt?.toISOString() ?? null,
      assignedById: w.assignedById,
      exercises: w.exercises.map(ex => ({
        id: ex.id,
        exerciseId: ex.exerciseId,
        name: ymvMeta.get(ex.exerciseId)?.name ?? getExerciseById(ex.exerciseId)?.name ?? 'Unknown exercise',
        targetSets: ex.targetSets,
        sets: ex.sets.map(s => ({
          setNumber: s.setNumber,
          setType: s.setType,
          targetRepsMin: s.targetRepsMin,
          targetRepsMax: s.targetRepsMax,
          targetWeightKg: s.targetWeightKg?.toString() ?? null,
          targetDurationSeconds: s.targetDurationSeconds,
          targetDistanceM: s.targetDistanceM?.toString() ?? null,
        })),
      })),
    })),
  })
}
