import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { computeProgression } from '@/lib/progression/engine'
import type { CompletedSet, ExerciseSession } from '@/lib/progression/types'

// GET /api/training/progression
// Query params: exerciseId (required), trackingType, equipment,
//               targetRepsMin, targetRepsMax, targetReps
//
// Returns a progression recommendation without modifying any data.
// Errors are always caught and returned as INSUFFICIENT_HISTORY to avoid
// blocking the workout logging flow.

export async function GET(req: NextRequest) {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    const url = new URL(req.url)
    const exerciseId = url.searchParams.get('exerciseId')
    if (!exerciseId) {
      return Response.json({ error: 'exerciseId is required' }, { status: 400 })
    }

    const trackingType   = url.searchParams.get('trackingType')  ?? 'strength'
    const equipment      = url.searchParams.get('equipment')     ?? ''
    const targetRepsMin  = parseIntParam(url.searchParams.get('targetRepsMin'))
    const targetRepsMax  = parseIntParam(url.searchParams.get('targetRepsMax'))
    const targetReps     = parseIntParam(url.searchParams.get('targetReps'))

    // Load pause configuration, treating a missing/errored row as "not paused".
    let paused = false
    try {
      const config = await prisma.progressionConfig.findUnique({
        where: { userId: user.id },
        select: { paused: true, pausedExerciseIds: true },
      })
      paused = (config?.paused ?? false) || (config?.pausedExerciseIds?.includes(exerciseId) ?? false)
    } catch {
      // Table may not exist yet — treat as not paused
    }

    // Bounded history: last 10 completed sessions within the past 180 days.
    const since = new Date()
    since.setDate(since.getDate() - 180)

    const rows = await prisma.workoutExercise.findMany({
      where: {
        exerciseId,
        workout: {
          userId: user.id,
          status: 'completed',
          completedAt: { gte: since },
        },
      },
      include: {
        sets: {
          where: { completed: true },
          orderBy: { setNumber: 'asc' },
          select: {
            setNumber: true,
            setType: true,
            actualReps: true,
            actualWeightKg: true,
          },
        },
        workout: {
          select: { id: true, completedAt: true },
        },
      },
      orderBy: { workout: { completedAt: 'desc' } },
      take: 10,
    })

    const sessions: ExerciseSession[] = rows
      .filter(r => r.workout.completedAt != null)
      .map(r => ({
        workoutId:   r.workout.id,
        completedAt: r.workout.completedAt!.toISOString(),
        sets: r.sets.map(s => ({
          setNumber:      s.setNumber,
          setType:        s.setType,
          actualReps:     s.actualReps,
          actualWeightKg: s.actualWeightKg != null ? Number(s.actualWeightKg) : null,
        } satisfies CompletedSet)),
      }))

    const recommendation = computeProgression({
      sessions,
      targetRepsMin,
      targetRepsMax,
      targetReps,
      trackingType,
      equipment,
      paused,
    })

    return Response.json({ recommendation })
  } catch {
    return Response.json({
      recommendation: { state: 'INSUFFICIENT_HISTORY', message: 'Progression data unavailable.' },
    })
  }
}

function parseIntParam(value: string | null): number | null {
  if (value == null) return null
  const n = parseInt(value, 10)
  return Number.isFinite(n) ? n : null
}
