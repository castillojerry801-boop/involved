import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { computeProgression } from '@/lib/progression/engine'
import { fingerprintSets } from '@/lib/progression/fingerprint'
import { getExerciseById } from '@/lib/exercises'
import type { CompletedSet, ExerciseSession, ProgressionState } from '@/lib/progression/types'

// POST /api/training/progression/apply
// Body: { workoutExerciseId, prescriptionFingerprint, expectedState?, expectedWeightKg? }
//
// Recomputes the progression recommendation server-side (never trusts client
// weights/reps) and updates target weight/reps on uncompleted working sets.
//
// Never modifies completed sets or historical data.
// Requires: authenticated user owns the workout, workout is not completed,
// workout is not trainer-assigned.
//
// The critical section (fingerprint check, alreadyApplied guard, ownership
// re-check, and updateMany) runs inside a Prisma interactive transaction so
// that concurrent Apply requests cannot produce duplicate weight increases and
// a workout completed or reassigned after the recommendation was fetched is
// caught atomically.

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    let body: unknown
    try { body = await req.json() } catch {
      return Response.json({ error: 'Invalid JSON' }, { status: 400 })
    }

    if (typeof body !== 'object' || body === null) {
      return Response.json({ error: 'Invalid request body' }, { status: 400 })
    }
    const { workoutExerciseId, prescriptionFingerprint, expectedState, expectedWeightKg } =
      body as Record<string, unknown>

    if (typeof workoutExerciseId !== 'string') {
      return Response.json({ error: 'workoutExerciseId is required' }, { status: 400 })
    }

    // Fast-fail ownership + status checks before the expensive history query.
    // These are re-checked atomically inside the transaction below.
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
            id:             true,
            setNumber:      true,
            setType:        true,
            targetReps:     true,
            targetRepsMin:  true,
            targetRepsMax:  true,
            targetWeightKg: true,
            completed:      true,
          },
        },
      },
    })

    if (!we || we.workout.userId !== user.id) {
      return Response.json({ error: 'Not found' }, { status: 404 })
    }
    if (we.workout.status === 'completed') {
      return Response.json({ error: 'Cannot apply progression to a completed workout' }, { status: 400 })
    }
    if (we.workout.assignedById != null) {
      return Response.json({ error: 'Cannot apply progression to trainer-assigned workouts' }, { status: 400 })
    }

    const { exerciseId, trackingType } = we
    const firstWorkingSet = we.sets.find(s => s.setType === 'working')
    const targetRepsMin   = firstWorkingSet?.targetRepsMin ?? null
    const targetRepsMax   = firstWorkingSet?.targetRepsMax ?? null
    const targetReps      = firstWorkingSet?.targetReps    ?? null
    const equipment       = getExerciseById(exerciseId)?.equipment ?? ''

    let paused = false
    let customIncrementKg: number | undefined
    try {
      const config = await prisma.progressionConfig.findUnique({
        where:  { userId: user.id },
        select: { paused: true, pausedExerciseIds: true, defaultIncrementKg: true },
      })
      paused = (config?.paused ?? false) || (config?.pausedExerciseIds?.includes(exerciseId) ?? false)
      if (config?.defaultIncrementKg != null) {
        customIncrementKg = Number(config.defaultIncrementKg)
      }
    } catch {
      return Response.json({ error: 'Could not load progression configuration' }, { status: 500 })
    }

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
          where:   { completed: true },
          orderBy: { setNumber: 'asc' },
          select: {
            setNumber: true,
            setType:   true,
            actualReps:     true,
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
      customIncrementKg,
    })

    // Ensure the recommendation the server just computed matches what the user
    // saw when they clicked Apply. If history, config, or pause state changed
    // since the recommendation was displayed, return 409 so the UI re-fetches.
    if (typeof expectedState === 'string' && recommendation.state !== (expectedState as ProgressionState)) {
      return Response.json({
        error:   'recommendation_changed',
        message: 'The recommendation changed since it was displayed. Please review the updated recommendation.',
      }, { status: 409 })
    }
    if (
      expectedState === 'INCREASE_WEIGHT' &&
      typeof expectedWeightKg === 'number' &&
      recommendation.suggestedWeightKg != null &&
      Math.abs(recommendation.suggestedWeightKg - expectedWeightKg) > 0.01
    ) {
      return Response.json({
        error:   'recommendation_changed',
        message: 'The recommendation changed since it was displayed. Please review the updated recommendation.',
      }, { status: 409 })
    }

    // States without a numeric suggestion — nothing to apply.
    if (
      recommendation.state !== 'INCREASE_WEIGHT' &&
      recommendation.state !== 'INCREASE_REPS' &&
      recommendation.state !== 'REDUCE_WEIGHT'
    ) {
      return Response.json({ ok: true, applied: null, state: recommendation.state })
    }

    // Actionable state: require a fingerprint.
    if (typeof prescriptionFingerprint !== 'string') {
      return Response.json({ error: 'prescriptionFingerprint is required' }, { status: 400 })
    }

    const suggestedWeightKg = recommendation.suggestedWeightKg
    const suggestedReps     = recommendation.suggestedReps

    if (
      (recommendation.state === 'INCREASE_WEIGHT' || recommendation.state === 'REDUCE_WEIGHT') &&
      suggestedWeightKg != null
    ) {
      // Run the fingerprint check, alreadyApplied guard, ownership re-check, and
      // update atomically to prevent TOCTOU races (concurrent Apply requests,
      // workout completion between check and write, trainer assignment changes).
      type TxOutcome = 'completed' | 'assigned' | 'stale' | 'alreadyApplied' | 'applied'
      const outcome = await prisma.$transaction(async (tx) => {
        const freshWe = await tx.workoutExercise.findUnique({
          where: { id: workoutExerciseId },
          select: {
            workout: { select: { status: true, assignedById: true } },
            sets: {
              orderBy: { setNumber: 'asc' },
              select: {
                id: true, setNumber: true, setType: true,
                targetWeightKg: true, targetReps: true,
                targetRepsMin: true, targetRepsMax: true, completed: true,
              },
            },
          },
        })

        if (!freshWe || freshWe.workout.status === 'completed') return 'completed' as TxOutcome
        if (freshWe.workout.assignedById != null) return 'assigned' as TxOutcome

        const serverFingerprint = fingerprintSets(freshWe.sets)
        if (serverFingerprint !== prescriptionFingerprint) return 'stale' as TxOutcome

        const uncompleted = freshWe.sets.filter(s => s.setType === 'working' && !s.completed)
        const alreadyApplied = uncompleted.some(
          s => s.targetWeightKg != null && Math.abs(Number(s.targetWeightKg) - suggestedWeightKg) < 0.01
        )
        if (alreadyApplied) return 'alreadyApplied' as TxOutcome

        await tx.workoutSet.updateMany({
          where: { workoutExerciseId, setType: 'working', completed: false },
          data:  { targetWeightKg: suggestedWeightKg },
        })
        return 'applied' as TxOutcome
      })

      if (outcome === 'completed') {
        return Response.json({ error: 'Cannot apply progression to a completed workout' }, { status: 400 })
      }
      if (outcome === 'assigned') {
        return Response.json({ error: 'Cannot apply progression to trainer-assigned workouts' }, { status: 400 })
      }
      if (outcome === 'stale') {
        return Response.json({
          error:   'stale_recommendation',
          message: 'The prescription has changed since this recommendation was generated. Please refresh.',
        }, { status: 409 })
      }
      if (outcome === 'alreadyApplied') {
        return Response.json({ ok: true, alreadyApplied: true })
      }
      return Response.json({ ok: true, applied: 'weight', suggestedWeightKg })
    }

    if (recommendation.state === 'INCREASE_REPS' && suggestedReps != null) {
      type TxOutcome = 'completed' | 'assigned' | 'stale' | 'alreadyApplied' | 'applied'
      const outcome = await prisma.$transaction(async (tx) => {
        const freshWe = await tx.workoutExercise.findUnique({
          where: { id: workoutExerciseId },
          select: {
            workout: { select: { status: true, assignedById: true } },
            sets: {
              orderBy: { setNumber: 'asc' },
              select: {
                id: true, setNumber: true, setType: true,
                targetWeightKg: true, targetReps: true,
                targetRepsMin: true, targetRepsMax: true, completed: true,
              },
            },
          },
        })

        if (!freshWe || freshWe.workout.status === 'completed') return 'completed' as TxOutcome
        if (freshWe.workout.assignedById != null) return 'assigned' as TxOutcome

        const serverFingerprint = fingerprintSets(freshWe.sets)
        if (serverFingerprint !== prescriptionFingerprint) return 'stale' as TxOutcome

        const uncompleted = freshWe.sets.filter(s => s.setType === 'working' && !s.completed)
        const alreadyApplied = uncompleted.some(s => s.targetReps === suggestedReps)
        if (alreadyApplied) return 'alreadyApplied' as TxOutcome

        await tx.workoutSet.updateMany({
          where: { workoutExerciseId, setType: 'working', completed: false },
          data:  { targetReps: suggestedReps },
        })
        return 'applied' as TxOutcome
      })

      if (outcome === 'completed') {
        return Response.json({ error: 'Cannot apply progression to a completed workout' }, { status: 400 })
      }
      if (outcome === 'assigned') {
        return Response.json({ error: 'Cannot apply progression to trainer-assigned workouts' }, { status: 400 })
      }
      if (outcome === 'stale') {
        return Response.json({
          error:   'stale_recommendation',
          message: 'The prescription has changed since this recommendation was generated. Please refresh.',
        }, { status: 409 })
      }
      if (outcome === 'alreadyApplied') {
        return Response.json({ ok: true, alreadyApplied: true })
      }
      return Response.json({ ok: true, applied: 'reps', suggestedReps })
    }

    return Response.json({ ok: true, applied: null, state: recommendation.state })
  } catch {
    return Response.json({ error: 'Failed to apply progression' }, { status: 500 })
  }
}
