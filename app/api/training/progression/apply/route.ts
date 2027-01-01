import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { computeProgression } from '@/lib/progression/engine'
import { fingerprintSets } from '@/lib/progression/fingerprint'
import { getExerciseById } from '@/lib/exercises'
import type { CompletedSet, ExerciseSession } from '@/lib/progression/types'

// POST /api/training/progression/apply
// Body: { workoutExerciseId: string }
//
// Recomputes the progression recommendation server-side (never trusts client
// weights/reps) and updates target weight/reps on uncompleted working sets.
//
// Never modifies completed sets or historical data.
// Requires: authenticated user owns the workout, workout is not completed,
// workout is not trainer-assigned.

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
    const { workoutExerciseId, prescriptionFingerprint } = body as Record<string, unknown>
    if (typeof workoutExerciseId !== 'string') {
      return Response.json({ error: 'workoutExerciseId is required' }, { status: 400 })
    }

    // Resolve prescription + ownership check from DB.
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
    const firstWorkingSet  = we.sets.find(s => s.setType === 'working')
    const targetRepsMin    = firstWorkingSet?.targetRepsMin  ?? null
    const targetRepsMax    = firstWorkingSet?.targetRepsMax  ?? null
    const targetReps       = firstWorkingSet?.targetReps     ?? null
    const equipment        = getExerciseById(exerciseId)?.equipment ?? ''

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

    // Helper: validate fingerprint and guard against duplicate applies for weight updates.
    function validateAndGuardWeight(suggested: number): Response | null {
      if (typeof prescriptionFingerprint !== 'string') {
        return Response.json({ error: 'prescriptionFingerprint is required' }, { status: 400 })
      }
      const serverFingerprint = fingerprintSets(we!.sets)
      if (serverFingerprint !== prescriptionFingerprint) {
        return Response.json({
          error: 'stale_recommendation',
          message: 'The prescription has changed since this recommendation was generated. Please refresh.',
        }, { status: 409 })
      }
      const alreadyApplied = we!.sets
        .filter(s => s.setType === 'working' && !s.completed)
        .some(s => s.targetWeightKg != null && Math.abs(Number(s.targetWeightKg) - suggested) < 0.01)
      if (alreadyApplied) return Response.json({ ok: true, alreadyApplied: true })
      return null
    }

    function validateAndGuardReps(suggested: number): Response | null {
      if (typeof prescriptionFingerprint !== 'string') {
        return Response.json({ error: 'prescriptionFingerprint is required' }, { status: 400 })
      }
      const serverFingerprint = fingerprintSets(we!.sets)
      if (serverFingerprint !== prescriptionFingerprint) {
        return Response.json({
          error: 'stale_recommendation',
          message: 'The prescription has changed since this recommendation was generated. Please refresh.',
        }, { status: 409 })
      }
      const alreadyApplied = we!.sets
        .filter(s => s.setType === 'working' && !s.completed)
        .some(s => s.targetReps === suggested)
      if (alreadyApplied) return Response.json({ ok: true, alreadyApplied: true })
      return null
    }

    if (recommendation.state === 'INCREASE_WEIGHT' && recommendation.suggestedWeightKg != null) {
      const guard = validateAndGuardWeight(recommendation.suggestedWeightKg)
      if (guard) return guard
      await prisma.workoutSet.updateMany({
        where: { workoutExerciseId, setType: 'working', completed: false },
        data:  { targetWeightKg: recommendation.suggestedWeightKg },
      })
      return Response.json({ ok: true, applied: 'weight', suggestedWeightKg: recommendation.suggestedWeightKg })
    }

    if (recommendation.state === 'INCREASE_REPS' && recommendation.suggestedReps != null) {
      const guard = validateAndGuardReps(recommendation.suggestedReps)
      if (guard) return guard
      await prisma.workoutSet.updateMany({
        where: { workoutExerciseId, setType: 'working', completed: false },
        data:  { targetReps: recommendation.suggestedReps },
      })
      return Response.json({ ok: true, applied: 'reps', suggestedReps: recommendation.suggestedReps })
    }

    if (recommendation.state === 'REDUCE_WEIGHT' && recommendation.suggestedWeightKg != null) {
      const guard = validateAndGuardWeight(recommendation.suggestedWeightKg)
      if (guard) return guard
      await prisma.workoutSet.updateMany({
        where: { workoutExerciseId, setType: 'working', completed: false },
        data:  { targetWeightKg: recommendation.suggestedWeightKg },
      })
      return Response.json({ ok: true, applied: 'weight', suggestedWeightKg: recommendation.suggestedWeightKg })
    }

    // State doesn't have a direct numeric suggestion to apply.
    return Response.json({ ok: true, applied: null, state: recommendation.state })
  } catch {
    return Response.json({ error: 'Failed to apply progression' }, { status: 500 })
  }
}
