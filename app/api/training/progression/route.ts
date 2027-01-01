import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { computeProgression, isSessionComplete } from '@/lib/progression/engine'
import { fingerprintSets } from '@/lib/progression/fingerprint'
import { resolveExerciseMeta } from '@/lib/ymove/resolver'
import type { CompletedSet, ExerciseSession } from '@/lib/progression/types'

// GET /api/training/progression?workoutExerciseId=<uuid>
//
// Resolves all prescription parameters (exerciseId, trackingType, targetReps*)
// from the database — never trusts client-supplied values.
//
// Verifies: authenticated user owns the workout, workout is not completed,
// workout is not trainer-assigned.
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
    const workoutExerciseId = url.searchParams.get('workoutExerciseId')
    if (!workoutExerciseId) {
      return Response.json({ error: 'workoutExerciseId is required' }, { status: 400 })
    }

    // Resolve prescription entirely from the database.
    const we = await prisma.workoutExercise.findUnique({
      where: { id: workoutExerciseId },
      select: {
        exerciseId:   true,
        trackingType: true,
        workout: {
          select: { userId: true, status: true, assignedById: true },
        },
        sets: {
          orderBy: { setNumber: 'asc' },
          select: {
            id:            true,
            setNumber:     true,
            setType:       true,
            targetReps:    true,
            targetRepsMin: true,
            targetRepsMax: true,
            targetWeightKg: true,
            completed:     true,
          },
        },
      },
    })

    if (!we || we.workout.userId !== user.id) {
      return Response.json({ error: 'Not found' }, { status: 404 })
    }
    if (!['planned', 'in_progress'].includes(we.workout.status)) {
      return Response.json({
        recommendation: { state: 'UNSUPPORTED', message: 'Progression is only available for planned or in-progress personal workouts.' },
      })
    }
    if (we.workout.assignedById != null) {
      return Response.json({
        recommendation: { state: 'UNSUPPORTED', message: 'Progression tracking is not available for trainer-assigned workouts.' },
      })
    }

    const { exerciseId, trackingType } = we
    const firstWorkingSet  = we.sets.find(s => s.setType === 'working')
    const targetRepsMin    = firstWorkingSet?.targetRepsMin  ?? null
    const targetRepsMax    = firstWorkingSet?.targetRepsMax  ?? null
    const targetReps       = firstWorkingSet?.targetReps     ?? null
    const prescriptionFingerprint = fingerprintSets(we.sets, exerciseId)

    // Compute the current prescribed weight from uncompleted working sets.
    // When sets have mixed targetWeightKg, use the minimum (conservative).
    const uncompletedWorkingWeights = we.sets
      .filter(s => s.setType === 'working' && !s.completed && s.targetWeightKg != null)
      .map(s => Number(s.targetWeightKg))
    const currentPrescribedWeightKg = uncompletedWorkingWeights.length > 0
      ? Math.min(...uncompletedWorkingWeights)
      : undefined

    // Resolve equipment through the unified resolver (handles static catalog,
    // YMove exercises and custom exercises).
    const exerciseMeta = await resolveExerciseMeta(exerciseId, user.id, prisma)
    const equipment = exerciseMeta?.equipment ?? ''

    // Load pause configuration.
    // A config load failure returns INSUFFICIENT_HISTORY rather than silently
    // treating the user as "not paused" — we cannot make a safe recommendation
    // without knowing the user's pause preferences.
    let globallyPaused = false
    let paused = false
    let customIncrementKg: number | undefined
    try {
      const config = await prisma.progressionConfig.findUnique({
        where:  { userId: user.id },
        select: { paused: true, pausedExerciseIds: true, defaultIncrementKg: true },
      })
      globallyPaused = config?.paused ?? false
      // Global pause takes precedence over per-exercise pause state.
      paused = globallyPaused || (config?.pausedExerciseIds?.includes(exerciseId) ?? false)
      if (config?.defaultIncrementKg != null) {
        customIncrementKg = Number(config.defaultIncrementKg)
      }
    } catch {
      return Response.json({
        recommendation: { state: 'INSUFFICIENT_HISTORY', message: 'Could not load progression configuration.' },
      })
    }

    // Bounded history: last 10 completed sessions within the past 180 days.
    // All working sets are fetched (not just completed ones) so that incomplete
    // sessions (user logged no actual data) can be detected and excluded.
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
          orderBy: { setNumber: 'asc' },
          select: {
            setNumber:      true,
            setType:        true,
            targetReps:     true,
            targetRepsMin:  true,
            targetRepsMax:  true,
            actualReps:     true,
            actualWeightKg: true,
            completed:      true,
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
      // Filter sessions whose historical trackingType differs from the current one.
      // When trackingType is absent on a row (old data), keep it for backward compat.
      .filter(r => !r.trackingType || r.trackingType === trackingType)
      .map(r => {
        const firstWorking = r.sets.find(s => s.setType === 'working')
        return {
          workoutId:             r.workout.id,
          completedAt:           r.workout.completedAt!.toISOString(),
          // Use the prescription that was in effect for THIS historical session,
          // not the current workout's prescription.
          prescribedRepsMin:     firstWorking?.targetRepsMin ?? undefined,
          prescribedRepsMax:     firstWorking?.targetRepsMax ?? undefined,
          prescribedReps:        firstWorking?.targetReps    ?? undefined,
          prescribedTrackingType: r.trackingType ?? null,
          sets: r.sets.map(s => ({
            setNumber:      s.setNumber,
            setType:        s.setType,
            actualReps:     s.actualReps,
            actualWeightKg: s.actualWeightKg != null ? Number(s.actualWeightKg) : null,
            completed:      s.completed,
          } satisfies CompletedSet)),
        }
      })
      .filter(isSessionComplete)

    const recommendation = computeProgression({
      sessions,
      targetRepsMin,
      targetRepsMax,
      targetReps,
      trackingType,
      equipment,
      paused,
      customIncrementKg,
      currentPrescribedWeightKg,
    })

    return Response.json({ recommendation, prescriptionFingerprint, globallyPaused })
  } catch {
    return Response.json({
      recommendation: { state: 'INSUFFICIENT_HISTORY', message: 'Progression data unavailable.' },
    })
  }
}
