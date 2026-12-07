import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { prisma } from '@/lib/prisma'
import { resolveExerciseMeta } from '@/lib/ymove/resolver'
import { findNextInfo, formatPrescribed } from '@/lib/training/live-activity-state'
import type { LAExercise, LASet } from '@/lib/training/live-activity-state'

// Called exclusively by CompleteSetIntent (iOS Lock Screen button).
// Authenticates via Bearer token from the shared App Group UserDefaults.

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get('Authorization')
  if (!authHeader?.startsWith('Bearer ')) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const token = authHeader.slice(7)

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth:   { autoRefreshToken: false, persistSession: false },
    }
  )

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json() as {
    workoutId: string
    workoutExerciseId: string
    expectedSetId: string
    actualReps?: number
    actualWeightKg?: number
    actualDurationSeconds?: number
    restSeconds: number
  }

  const { workoutId, workoutExerciseId, expectedSetId, restSeconds } = body

  if (!workoutId || !workoutExerciseId || !expectedSetId) {
    return Response.json({ error: 'Missing required fields' }, { status: 400 })
  }

  try {
    // Verify the workout belongs to this user
    const workout = await prisma.workout.findFirst({
      where: { id: workoutId, userId: user.id },
      select: { id: true, title: true },
    })
    if (!workout) return Response.json({ error: 'Not found' }, { status: 404 })

    // Verify the set exists, belongs to this workout, and hasn't been completed
    const set = await prisma.workoutSet.findFirst({
      where: {
        id: expectedSetId,
        workoutExercise: { id: workoutExerciseId, workoutId },
      },
      select: { id: true, completed: true, setNumber: true, workoutExerciseId: true },
    })
    if (!set) return Response.json({ error: 'Set not found' }, { status: 404 })

    // Idempotency: if already completed by a previous tap, return current state
    if (set.completed) {
      const activityState = await buildActivityStateForWorkout(workout.id, workout.title, restSeconds, user.id)
      return Response.json({ activityState, alreadyCompleted: true })
    }

    const isCompleted =
      (body.actualReps != null && body.actualReps > 0) ||
      (body.actualDurationSeconds != null && body.actualDurationSeconds > 0)

    if (!isCompleted) {
      return Response.json({ error: 'actualReps or actualDurationSeconds required' }, { status: 422 })
    }

    // Complete the set
    await prisma.workoutSet.update({
      where: { id: expectedSetId },
      data: {
        completed:             true,
        completedAt:           new Date(),
        actualReps:            body.actualReps    ?? null,
        actualWeightKg:        body.actualWeightKg ?? null,
        actualDurationSeconds: body.actualDurationSeconds ?? null,
      },
    })

    // Build the response state (now shows rest + "up next")
    const restEndsAtSec = Date.now() / 1000 + restSeconds
    const activityState = await buildActivityStateForWorkout(
      workout.id,
      workout.title,
      restSeconds,
      user.id,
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
  restEndsAtSec: number
}

async function buildActivityStateForWorkout(
  workoutId: string,
  workoutTitle: string,
  restSeconds: number,
  userId: string,
  restingOpts?: RestingOpts,
) {
  // Load exercises + sets from DB
  const dbExercises = await prisma.workoutExercise.findMany({
    where: { workoutId },
    orderBy: { order: 'asc' },
    select: {
      id: true,
      order: true,
      restSeconds: true,
      trackingType: true,
      exerciseId: true,
      sets: {
        orderBy: { setNumber: 'asc' },
        select: {
          id: true,
          setNumber: true,
          completed: true,
          targetReps: true,
          targetRepsMin: true,
          targetRepsMax: true,
          targetWeightKg: true,
          targetDurationSeconds: true,
        },
      },
    },
  })

  // Resolve exercise names (batch via Promise.all)
  const metas = await Promise.all(
    dbExercises.map(ex => resolveExerciseMeta(ex.exerciseId, userId, prisma))
  )

  const laExercises: LAExercise[] = dbExercises.map((ex, i) => ({
    id:           ex.id,
    exerciseId:   ex.exerciseId,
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
      completed:              s.completed,
    })) as LASet[],
  }))

  if (restingOpts) {
    const { workoutExerciseId, justCompletedSetNumber, restEndsAtSec } = restingOpts
    const ex = laExercises.find(e => e.id === workoutExerciseId)
    const { nextExerciseName, nextSetLabel } = findNextInfo(laExercises, workoutExerciseId, justCompletedSetNumber)
    const completedSet = ex?.sets.find(s => s.setNumber === justCompletedSetNumber)

    return {
      workoutId,
      workoutTitle,
      exerciseName:          ex?.exercise?.name ?? '',
      setNumber:             justCompletedSetNumber,
      totalSets:             ex?.sets.length ?? 1,
      prescribedDisplay:     completedSet ? formatPrescribed(completedSet) : '',
      workoutExerciseId,
      currentSetId:          '',
      actualReps:            0,
      actualWeightKg:        0,
      actualDurationSeconds: 0,
      restSeconds,
      nextExerciseName,
      nextSetLabel,
      restEndsAt:            restEndsAtSec,
      isResting:             true,
      isFinished:            false,
    }
  }

  // Find next uncompleted set
  const strengthTypes = ['strength', 'bodyweight', 'assisted', 'carry', 'isometric']
  for (const ex of laExercises) {
    if (!strengthTypes.includes(ex.trackingType)) continue
    const nextSet = ex.sets.find(s => !s.completed)
    if (!nextSet) continue
    const { nextExerciseName, nextSetLabel } = findNextInfo(laExercises, ex.id, nextSet.setNumber)

    return {
      workoutId,
      workoutTitle,
      exerciseName:          ex.exercise?.name ?? '',
      setNumber:             nextSet.setNumber,
      totalSets:             ex.sets.length,
      prescribedDisplay:     formatPrescribed(nextSet),
      workoutExerciseId:     ex.id,
      currentSetId:          nextSet.id,
      actualReps:            nextSet.targetReps ?? nextSet.targetRepsMin ?? 0,
      actualWeightKg:        nextSet.targetWeightKg ?? 0,
      actualDurationSeconds: nextSet.targetDurationSeconds ?? 0,
      restSeconds:           ex.restSeconds ?? restSeconds,
      nextExerciseName,
      nextSetLabel,
      restEndsAt:            undefined,
      isResting:             false,
      isFinished:            false,
    }
  }

  // All sets done
  return {
    workoutId, workoutTitle,
    exerciseName: '', setNumber: 1, totalSets: 1, prescribedDisplay: '',
    workoutExerciseId: '', currentSetId: '',
    actualReps: 0, actualWeightKg: 0, actualDurationSeconds: 0,
    restSeconds, nextExerciseName: '', nextSetLabel: '',
    restEndsAt: undefined, isResting: false, isFinished: true,
  }
}
