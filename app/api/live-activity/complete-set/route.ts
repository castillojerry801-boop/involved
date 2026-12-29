import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { resolveExerciseMeta } from '@/lib/ymove/resolver'
import { findNextSet, formatPrescribed, hasSpecificTarget, computeLogDescription } from '@/lib/training/live-activity-state'
import { groupId, groupedRoundRest } from '@/lib/training/groups'
import type { LAExercise, LASet } from '@/lib/training/live-activity-state'

// Called exclusively by CompleteSetIntent (iOS Lock Screen button).
// Authenticates via Bearer token from the shared App Group UserDefaults.

const setCount = z.int32().nonnegative()
const completeSetBody = z.object({
  workoutId: z.string().min(1),
  workoutExerciseId: z.string().min(1),
  expectedSetId: z.string().min(1),
  restSeconds: setCount,
  actualReps: setCount.nullish(),
  actualWeightKg: z.number().nonnegative().max(99_999.99).nullish(),
  actualDurationSeconds: setCount.nullish(),
  completionOnly: z.boolean().optional(),
})

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get('Authorization')
  if (!authHeader?.startsWith('Bearer ')) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const token = authHeader.slice(7).trim()
  if (!token) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth:   { autoRefreshToken: false, persistSession: false },
    }
  )

  const { data: { user } } = await supabase.auth.getUser(token)
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = completeSetBody.safeParse(await req.json().catch(() => undefined))
  if (!parsed.success) return Response.json({ error: 'Invalid set data' }, { status: 400 })

  const body = parsed.data
  const { workoutId, workoutExerciseId, expectedSetId, restSeconds } = body
  const setScope = {
    id: expectedSetId,
    workoutExercise: { id: workoutExerciseId, workoutId, workout: { userId: user.id } },
  }

  try {
    // ── Ownership verification ─────────────────────────────────────────────────
    const workout = await prisma.workout.findFirst({
      where: { id: workoutId, userId: user.id },
      select: { id: true, title: true },
    })
    if (!workout) return Response.json({ error: 'Not found' }, { status: 404 })

    const set = await prisma.workoutSet.findFirst({
      where: setScope,
      select: { id: true, setNumber: true, completed: true, completedAt: true },
    })
    if (!set) return Response.json({ error: 'Set not found' }, { status: 404 })

    // ── Idempotency: already completed ─────────────────────────────────────────
    // Reconstruct the original rest deadline from completedAt so the duplicate
    // tap neither restarts nor erases the countdown on the Lock Screen.
    if (set.completed) {
      const restEndsAtSec = set.completedAt
        ? set.completedAt.getTime() / 1000 + restSeconds
        : Date.now() / 1000 + restSeconds
      const activityState = await buildActivityState(
        workout.id, workout.title, restSeconds, user.id,
        { workoutExerciseId, justCompletedSetNumber: set.setNumber, restEndsAtSec },
      )
      return Response.json({ activityState, alreadyCompleted: true })
    }

    const hasActualValues =
      (body.actualReps != null && body.actualReps > 0) ||
      (body.actualDurationSeconds != null && body.actualDurationSeconds > 0)

    if (!body.completionOnly && !hasActualValues) {
      return Response.json({ error: 'actualReps or actualDurationSeconds required' }, { status: 422 })
    }

    // ── Atomic conditional update ───────────────────────────────────────────────
    // Guard includes completed = false so a racing duplicate request is a no-op.
    const result = await prisma.workoutSet.updateMany({
      where: { ...setScope, completed: false },
      data: {
        completed:             true,
        completedAt:           new Date(),
        ...(body.completionOnly ? {} : {
          actualReps:            body.actualReps ?? null,
          actualWeightKg:        body.actualWeightKg ?? null,
          actualDurationSeconds: body.actualDurationSeconds ?? null,
        }),
      },
    })

    if (result.count === 0) {
      // Race: completed between our read and write. Re-read completedAt to
      // reconstruct the original deadline — the winning request set it milliseconds ago.
      const raced = await prisma.workoutSet.findFirst({
        where: { ...setScope, completed: true },
        select: { setNumber: true, completedAt: true },
      })
      if (!raced) return Response.json({ error: 'Set could not be confirmed' }, { status: 409 })

      const restEndsAtSec = raced.completedAt
        ? raced.completedAt.getTime() / 1000 + restSeconds
        : Date.now() / 1000 + restSeconds
      const activityState = await buildActivityState(
        workout.id, workout.title, restSeconds, user.id,
        { workoutExerciseId, justCompletedSetNumber: raced.setNumber, restEndsAtSec },
      )
      return Response.json({ activityState, alreadyCompleted: true })
    }

    // ── Build resting state (data = NEXT set) ──────────────────────────────────
    const restEndsAtSec = Date.now() / 1000 + restSeconds
    const activityState = await buildActivityState(
      workout.id, workout.title, restSeconds, user.id,
      { workoutExerciseId, justCompletedSetNumber: set.setNumber, restEndsAtSec },
    )

    return Response.json({ activityState })
  } catch {
    return Response.json({ error: 'Failed to complete set' }, { status: 500 })
  }
}

// ── State builder ─────────────────────────────────────────────────────────────

interface RestingOpts {
  workoutExerciseId: string
  justCompletedSetNumber: number
  restEndsAtSec: number      // Unix seconds
}

async function buildActivityState(
  workoutId: string,
  workoutTitle: string,
  restSeconds: number,
  userId: string,
  restingOpts?: RestingOpts,
) {
  const dbExercises = await prisma.workoutExercise.findMany({
    where: { workoutId },
    orderBy: { order: 'asc' },
    select: {
      id: true,
      restSeconds: true,
      trackingType: true,
      sequencingGroup: true,
      exerciseId: true,
      sets: {
        orderBy: { setNumber: 'asc' },
        select: {
          id: true, setNumber: true, completed: true,
          targetReps: true, targetRepsMin: true, targetRepsMax: true,
          targetWeightKg: true, targetDurationSeconds: true, restSeconds: true,
        },
      },
    },
  })

  const metas = await Promise.all(
    dbExercises.map(ex => resolveExerciseMeta(ex.exerciseId, userId, prisma))
  )

  const laExercises: LAExercise[] = dbExercises.map((ex, i) => ({
    id:           ex.id,
    exerciseId:   ex.exerciseId,
    sequencingGroup: ex.sequencingGroup,
    trackingType: ex.trackingType ?? 'strength',
    restSeconds:  ex.restSeconds,
    exercise:     metas[i] ? { id: ex.exerciseId, name: metas[i]!.name } : null,
    sets: ex.sets.map(s => ({
      id:                     s.id,
      setNumber:              s.setNumber,
      targetReps:             s.targetReps,
      targetRepsMin:          s.targetRepsMin,
      targetRepsMax:          s.targetRepsMax,
      targetWeightKg:         s.targetWeightKg ? Number(s.targetWeightKg) : null,
      targetDurationSeconds:  s.targetDurationSeconds,
      restSeconds:            s.restSeconds,
      completed:              s.completed,
    })) as LASet[],
  }))

  // ── Resting state: data = NEXT set ─────────────────────────────────────────
  if (restingOpts) {
    const { workoutExerciseId, justCompletedSetNumber, restEndsAtSec } = restingOpts
    const next = findNextSet(laExercises, workoutExerciseId, justCompletedSetNumber)
    const completedExercise = laExercises.find(ex => ex.id === workoutExerciseId)
    const completedSet = completedExercise?.sets.find(set => set.setNumber === justCompletedSetNumber)
    // Use the persisted prescription whenever present, not the stale timer
    // sent by the widget. Legacy clients without a prescription keep their
    // existing fallback. Group transitions use the same round rule as the UI.
    const actualRest = completedExercise && groupId(completedExercise)
      ? groupedRoundRest(laExercises, completedExercise, justCompletedSetNumber) ?? 0
      : completedSet?.restSeconds ?? restSeconds
    const deadline = restEndsAtSec - restSeconds + actualRest
    const shouldRest = actualRest > 0

    if (!next) {
      // Last set of workout — resting with no next action
      return {
        workoutId, workoutTitle,
        exerciseName: '', setNumber: 1, totalSets: 1,
        prescribedDisplay: '', logDescription: '',
        workoutExerciseId, currentSetId: '', hasSpecificTarget: false,
        actualReps: 0, actualWeightKg: 0, actualDurationSeconds: 0,
        restSeconds: actualRest, restEndsAt: shouldRest ? deadline : undefined,
        isResting: shouldRest, isFinished: false,
      }
    }

    const specific   = hasSpecificTarget(next.set)
    const hasPending = !next.set.id.startsWith('pending-')
    const canLog     = specific && hasPending

    return {
      workoutId, workoutTitle,
      exerciseName:          next.exerciseName,
      setNumber:             next.set.setNumber,
      totalSets:             next.totalSets,
      prescribedDisplay:     formatPrescribed(next.set),
      logDescription:        canLog ? computeLogDescription(next.set) : '',
      workoutExerciseId:     next.exerciseId,
      currentSetId:          hasPending ? next.set.id : '',
      hasSpecificTarget:     canLog,
      actualReps:            canLog ? (next.set.targetReps ?? next.set.targetRepsMin ?? 0) : 0,
      actualWeightKg:        canLog ? (next.set.targetWeightKg ?? 0) : 0,
      actualDurationSeconds: canLog ? (next.set.targetDurationSeconds ?? 0) : 0,
      restSeconds:           next.restSeconds,
      restEndsAt:            shouldRest ? deadline : undefined,
      isResting: shouldRest, isFinished: false,
    }
  }

  // ── Active state: first uncompleted set ───────────────────────────────────
  const strengthTypes = ['strength', 'bodyweight', 'assisted', 'carry', 'isometric']
  for (const ex of laExercises) {
    if (!strengthTypes.includes(ex.trackingType)) continue
    const nextSet = ex.sets.find(s => !s.completed)
    if (!nextSet) continue

    const specific   = hasSpecificTarget(nextSet)
    const hasPending = !nextSet.id.startsWith('pending-')
    const canLog     = specific && hasPending

    return {
      workoutId, workoutTitle,
      exerciseName:          ex.exercise?.name ?? '',
      setNumber:             nextSet.setNumber,
      totalSets:             ex.sets.length,
      prescribedDisplay:     formatPrescribed(nextSet),
      logDescription:        canLog ? computeLogDescription(nextSet) : '',
      workoutExerciseId:     ex.id,
      currentSetId:          hasPending ? nextSet.id : '',
      hasSpecificTarget:     canLog,
      actualReps:            canLog ? (nextSet.targetReps ?? nextSet.targetRepsMin ?? 0) : 0,
      actualWeightKg:        canLog ? (nextSet.targetWeightKg ?? 0) : 0,
      actualDurationSeconds: canLog ? (nextSet.targetDurationSeconds ?? 0) : 0,
      restSeconds:           nextSet.restSeconds ?? ex.restSeconds ?? restSeconds,
      restEndsAt:            undefined,
      isResting: false, isFinished: false,
    }
  }

  // All sets done
  return {
    workoutId, workoutTitle,
    exerciseName: '', setNumber: 1, totalSets: 1,
    prescribedDisplay: '', logDescription: '',
    workoutExerciseId: '', currentSetId: '', hasSpecificTarget: false,
    actualReps: 0, actualWeightKg: 0, actualDurationSeconds: 0,
    restSeconds, restEndsAt: undefined, isResting: false, isFinished: true,
  }
}
