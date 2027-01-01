import 'server-only'
import { NextRequest } from 'next/server'
import { Prisma } from '@prisma/client'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { computeProgression, isSessionComplete } from '@/lib/progression/engine'
import { fingerprintSets } from '@/lib/progression/fingerprint'
import { resolveExerciseMeta } from '@/lib/ymove/resolver'
import type { CompletedSet, ExerciseSession, ProgressionState } from '@/lib/progression/types'

// POST /api/training/progression/apply
// Body: {
//   workoutExerciseId:       string
//   prescriptionFingerprint: string   — SHA-256 of prescribed sets at fetch time
//   expectedState:           ProgressionState — state the user saw; required for actionable states
//   expectedWeightKg?:       number   — required when expectedState is INCREASE_WEIGHT or REDUCE_WEIGHT
//   expectedReps?:           number   — optional when expectedState is INCREASE_REPS (not applied)
// }
//
// INCREASE_REPS recommendations are rejected — rep targets are set by the coach/trainer.
// Individualized set weights (mixed targetWeightKg) are rejected.
// The critical section runs in a Serializable transaction with a conditional update
// (optimistic lock) so concurrent Apply requests cannot produce duplicate weight increases.
//
// Never modifies completed sets or historical data.
// Requires: authenticated user owns the workout, workout is planned or in_progress,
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
    const { workoutExerciseId, prescriptionFingerprint, expectedState, expectedWeightKg, expectedReps } =
      body as Record<string, unknown>

    if (typeof workoutExerciseId !== 'string') {
      return Response.json({ error: 'workoutExerciseId is required' }, { status: 400 })
    }

    // Fast-fail ownership + status checks before the expensive history query.
    // Re-checked atomically inside the serializable transaction below.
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
    // Only planned and in-progress personal workouts may receive progression updates.
    if (!['planned', 'in_progress'].includes(we.workout.status)) {
      return Response.json({
        error:   'ineligible_workout',
        message: 'Progression can only be applied to planned or in-progress personal workouts.',
      }, { status: 409 })
    }
    if (we.workout.assignedById != null) {
      return Response.json({ error: 'Cannot apply progression to trainer-assigned workouts' }, { status: 400 })
    }

    const { exerciseId, trackingType } = we
    const firstWorkingSet = we.sets.find(s => s.setType === 'working')
    const targetRepsMin   = firstWorkingSet?.targetRepsMin ?? null
    const targetRepsMax   = firstWorkingSet?.targetRepsMax ?? null
    const targetReps      = firstWorkingSet?.targetReps    ?? null
    // Resolve equipment through the unified resolver (handles YMove and custom exercises).
    const exerciseMeta = await resolveExerciseMeta(exerciseId, user.id, prisma)
    const equipment    = exerciseMeta?.equipment ?? ''

    // Current prescription weight from uncompleted working sets (conservative: use minimum).
    const uncompletedWorkingWeights = we.sets
      .filter(s => s.setType === 'working' && !s.completed && s.targetWeightKg != null)
      .map(s => Number(s.targetWeightKg))
    const currentPrescribedWeightKg = uncompletedWorkingWeights.length > 0
      ? Math.min(...uncompletedWorkingWeights)
      : undefined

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
      .filter(r => !r.trackingType || r.trackingType === trackingType)
      .map(r => {
        const firstWorking = r.sets.find(s => s.setType === 'working')
        return {
          workoutId:              r.workout.id,
          completedAt:            r.workout.completedAt!.toISOString(),
          prescribedRepsMin:      firstWorking?.targetRepsMin ?? undefined,
          prescribedRepsMax:      firstWorking?.targetRepsMax ?? undefined,
          prescribedReps:         firstWorking?.targetReps    ?? undefined,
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

    const ACTIONABLE_STATES = new Set<ProgressionState>(['INCREASE_WEIGHT', 'INCREASE_REPS', 'REDUCE_WEIGHT'])

    // For actionable recommendations, validate that the user is accepting what the server computed.
    if (ACTIONABLE_STATES.has(recommendation.state)) {
      // expectedState is required for all actionable states.
      if (typeof expectedState !== 'string') {
        return Response.json({ error: 'expectedState is required for actionable recommendations' }, { status: 400 })
      }
      // State must match.
      if (recommendation.state !== (expectedState as ProgressionState)) {
        return Response.json({
          error:   'recommendation_changed',
          message: 'The recommendation changed since it was displayed. Please review the updated recommendation.',
        }, { status: 409 })
      }
      // Weight must match for weight-change states.
      if (
        (recommendation.state === 'INCREASE_WEIGHT' || recommendation.state === 'REDUCE_WEIGHT') &&
        recommendation.suggestedWeightKg != null
      ) {
        if (typeof expectedWeightKg !== 'number') {
          return Response.json({ error: 'expectedWeightKg is required for weight-change recommendations' }, { status: 400 })
        }
        if (Math.abs(recommendation.suggestedWeightKg - expectedWeightKg) > 0.01) {
          return Response.json({
            error:   'recommendation_changed',
            message: 'The recommendation changed since it was displayed. Please review the updated recommendation.',
          }, { status: 409 })
        }
      }
      // Rep count must match for INCREASE_REPS (optional field — checked when provided).
      if (
        recommendation.state === 'INCREASE_REPS' &&
        typeof expectedReps === 'number' &&
        recommendation.suggestedReps != null &&
        recommendation.suggestedReps !== expectedReps
      ) {
        return Response.json({
          error:   'recommendation_changed',
          message: 'The recommendation changed since it was displayed. Please review the updated recommendation.',
        }, { status: 409 })
      }
    }

    // Non-actionable states (MAINTAIN, PAUSED, etc.) — nothing to apply.
    if (!ACTIONABLE_STATES.has(recommendation.state)) {
      return Response.json({ ok: true, applied: null, state: recommendation.state })
    }

    // INCREASE_REPS: rep targets are set by the coach/trainer and must not be auto-applied.
    if (recommendation.state === 'INCREASE_REPS') {
      return Response.json({
        error:   'rep_changes_not_applicable',
        message: 'Rep changes must be applied manually.',
      }, { status: 400 })
    }

    // Actionable weight states require a prescription fingerprint.
    if (typeof prescriptionFingerprint !== 'string') {
      return Response.json({ error: 'prescriptionFingerprint is required' }, { status: 400 })
    }

    const suggestedWeightKg = recommendation.suggestedWeightKg
    if (suggestedWeightKg == null) {
      return Response.json({ ok: true, applied: null, state: recommendation.state })
    }

    // Serializable transaction with optimistic-lock conditional update.
    // Revalidates: ownership, workout eligibility, trainer assignment, global pause,
    // prescription fingerprint, individualized set detection, alreadyApplied guard.
    // The conditional update (targetWeightKg = currentWeight in WHERE) ensures that
    // two concurrent Apply requests cannot both succeed — one will match 0 rows.
    type TxOutcome =
      | 'not_found'
      | 'ineligible'
      | 'assigned'
      | 'paused'
      | 'stale'
      | 'mixed_prescriptions'
      | 'alreadyApplied'
      | 'concurrent_update'
      | 'recommendation_changed'
      | 'applied'

    let outcome: TxOutcome
    try {
      outcome = await prisma.$transaction(async (tx) => {
        // 1. Re-load workout exercise with fresh prescribed sets.
        const freshWe = await tx.workoutExercise.findUnique({
          where: { id: workoutExerciseId },
          select: {
            exerciseId: true,
            workout: { select: { userId: true, status: true, assignedById: true } },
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

        // 2. Re-verify ownership, workout eligibility, trainer assignment.
        if (!freshWe || freshWe.workout.userId !== user.id) return 'not_found' as TxOutcome
        if (!['planned', 'in_progress'].includes(freshWe.workout.status)) return 'ineligible' as TxOutcome
        if (freshWe.workout.assignedById != null) return 'assigned' as TxOutcome

        // 3. Re-check pause state and increment config inside the transaction.
        // defaultIncrementKg is re-read here so that a config change between the
        // recommendation fetch and the Apply click is caught by the expectedWeightKg
        // comparison below (the re-run will produce a different suggestedWeightKg).
        const freshConfig = await tx.progressionConfig.findUnique({
          where:  { userId: user.id },
          select: { paused: true, pausedExerciseIds: true, defaultIncrementKg: true },
        })
        const freshPaused = (freshConfig?.paused ?? false) || (freshConfig?.pausedExerciseIds?.includes(exerciseId) ?? false)
        if (freshPaused) return 'paused' as TxOutcome

        // If defaultIncrementKg changed since the recommendation was fetched, the
        // suggested weight is different from what the user accepted. Reject so the
        // client can re-fetch with the updated configuration.
        const freshCustomIncrementKg = freshConfig?.defaultIncrementKg != null
          ? Number(freshConfig.defaultIncrementKg)
          : undefined
        if (freshCustomIncrementKg !== customIncrementKg) return 'recommendation_changed' as TxOutcome

        // 4. Fingerprint check — detects any prescription or exercise identity change.
        // exerciseId is included in the hash so an exercise swap also invalidates the fingerprint.
        const serverFingerprint = fingerprintSets(freshWe.sets, freshWe.exerciseId)
        if (serverFingerprint !== prescriptionFingerprint) return 'stale' as TxOutcome

        // 5. Mixed prescription check — reject individualized weight prescriptions.
        const uncompleted = freshWe.sets.filter(s => s.setType === 'working' && !s.completed)
        const weightValues = uncompleted.map(s => (s.targetWeightKg != null ? Number(s.targetWeightKg) : null))
        const uniqueWeightKeys = new Set(weightValues.map(w => (w != null ? String(w) : 'null')))
        if (uniqueWeightKeys.size > 1) return 'mixed_prescriptions' as TxOutcome

        const currentWeight = weightValues[0] ?? null  // uniform value (null or a single number)

        // 6. Already-applied guard — idempotency for duplicate requests.
        const alreadyApplied = uncompleted.some(
          s => s.targetWeightKg != null && Math.abs(Number(s.targetWeightKg) - suggestedWeightKg) < 0.01
        )
        if (alreadyApplied) return 'alreadyApplied' as TxOutcome

        // 7. Conditional update (optimistic lock).
        // If any concurrent request already changed targetWeightKg, the WHERE clause
        // won't match and count = 0 → concurrent_update.
        // Only targetWeightKg is updated — targetReps/targetRepsMin/targetRepsMax are preserved.
        const updated = await tx.workoutSet.updateMany({
          where: {
            workoutExerciseId,
            setType:   'working',
            completed: false,
            targetWeightKg: currentWeight as (number | null | undefined),
          },
          data: { targetWeightKg: suggestedWeightKg },
        })
        if (updated.count === 0) return 'concurrent_update' as TxOutcome

        return 'applied' as TxOutcome
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
    } catch (err) {
      // Prisma P2034: transaction conflict (serialization failure or deadlock).
      // Treat as a concurrent update — the client should retry.
      const prismaErr = err as { code?: string }
      if (prismaErr?.code === 'P2034') {
        return Response.json({
          error:   'concurrent_update',
          message: 'Another update occurred simultaneously. Please retry.',
        }, { status: 409 })
      }
      throw err
    }

    switch (outcome) {
      case 'not_found':
        return Response.json({ error: 'Not found' }, { status: 404 })
      case 'ineligible':
        return Response.json({
          error:   'ineligible_workout',
          message: 'Progression can only be applied to planned or in-progress personal workouts.',
        }, { status: 409 })
      case 'assigned':
        return Response.json({ error: 'Cannot apply progression to trainer-assigned workouts' }, { status: 400 })
      case 'paused':
        return Response.json({
          error:   'recommendation_changed',
          message: 'Progression was paused. Please review the updated recommendation.',
        }, { status: 409 })
      case 'recommendation_changed':
        return Response.json({
          error:   'recommendation_changed',
          message: 'The recommendation changed since it was displayed. Please review the updated recommendation.',
        }, { status: 409 })
      case 'stale':
        return Response.json({
          error:   'stale_recommendation',
          message: 'The prescription has changed since this recommendation was generated. Please refresh.',
        }, { status: 409 })
      case 'mixed_prescriptions':
        return Response.json({
          error:   'mixed_prescriptions',
          message: 'Sets have individualized weight prescriptions. Apply progression manually.',
        }, { status: 409 })
      case 'alreadyApplied':
        return Response.json({ ok: true, alreadyApplied: true })
      case 'concurrent_update':
        return Response.json({
          error:   'concurrent_update',
          message: 'Another update occurred simultaneously. Please retry.',
        }, { status: 409 })
      case 'applied':
        return Response.json({ ok: true, applied: 'weight', suggestedWeightKg })
    }
  } catch {
    return Response.json({ error: 'Failed to apply progression' }, { status: 500 })
  }
}
