import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { getExerciseById } from '@/lib/exercises'
import { isCustomExerciseId, isYmvId } from '@/lib/exercises/identity'
import { validWorkoutGroups } from '@/lib/training/groups'
import { resolveExerciseMeta, verifyYmvIds } from '@/lib/ymove/resolver'
import { verifyCustomExerciseIds } from '@/lib/training/custom-exercises'
import { parseCalendarDate } from '@/lib/checkins/schedule'
import { validDistanceM } from '@/lib/training/distance'

// ─── GET: list workouts ───────────────────────────────────────────────────────

export async function GET(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { searchParams } = req.nextUrl
  const status = searchParams.get('status')       // planned|in_progress|completed
  const date   = searchParams.get('date')         // YYYY-MM-DD
  const limit  = Math.min(parseInt(searchParams.get('limit') ?? '20'), 50)

  try {
    const workouts = await prisma.workout.findMany({
      where: {
        userId: user.id,
        ...(status ? { status: status as 'planned' | 'in_progress' | 'completed' | 'skipped' } : {}),
        ...(date   ? { scheduledDate: new Date(date) } : {}),
      },
      include: {
        exercises: {
          orderBy: { order: 'asc' },
          include: { sets: { orderBy: { setNumber: 'asc' } } },
        },
      },
      orderBy: [{ scheduledDate: 'desc' }, { createdAt: 'desc' }],
      take: limit,
    })

    // Hydrate exercise metadata — resolves ymove, custom, and exercisedb IDs
    const hydrated = await Promise.all(
      workouts.map(async w => ({
        ...w,
        exercises: await Promise.all(
          w.exercises.map(async ex => ({
            ...ex,
            exercise: await resolveExerciseMeta(ex.exerciseId, user.id, prisma),
          }))
        ),
      }))
    )

    return Response.json({ workouts: hydrated })
  } catch {
    return Response.json({ error: 'Failed to load workouts' }, { status: 500 })
  }
}

// ─── POST: create workout ─────────────────────────────────────────────────────

const VALID_SET_TYPES = new Set(['warmup', 'working', 'drop', 'amrap', 'failure'])
const VALID_TRACKING_TYPES = new Set(['strength', 'bodyweight', 'assisted', 'cardio', 'carry', 'isometric', 'intervals'])

interface CreateWorkoutBody {
  title: string
  notes?: string
  scheduledDate?: string       // YYYY-MM-DD; omit to start immediately
  source?: 'manual' | 'coach_generated' | 'trainer_assigned'
  startNow?: boolean
  exercises?: Array<{
    exerciseId: string
    order?: number
    sequencingGroup?: string | null
    trackingType?: string
    notes?: string
    targetSets?: number
    restSeconds?: number
    sets?: Array<{
      setNumber: number
      setType?: string
      targetReps?: number
      targetRepsMin?: number
      targetRepsMax?: number
      targetWeightKg?: number
      targetDurationSeconds?: number
      targetDistanceM?: number
      restSeconds?: number
    }>
  }>
}

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => null) as CreateWorkoutBody | null

  if (!body || typeof body.title !== 'string' || !body.title.trim()) {
    return Response.json({ error: 'Title is required' }, { status: 400 })
  }

  if (body.exercises !== undefined && !Array.isArray(body.exercises)) {
    return Response.json({ error: 'exercises must be an array' }, { status: 400 })
  }

  const MAX_EXERCISES = 50
  const MAX_SETS_PER_EXERCISE = 50
  if ((body.exercises ?? []).length > MAX_EXERCISES) {
    return Response.json({ error: `Workout cannot have more than ${MAX_EXERCISES} exercises` }, { status: 400 })
  }
  if (body.title.trim().length > 200 || (body.notes != null && typeof body.notes !== 'string') ||
      (body.startNow !== undefined && typeof body.startNow !== 'boolean') ||
      (body.source !== undefined && !['manual', 'coach_generated', 'trainer_assigned'].includes(body.source)) ||
      (body.scheduledDate !== undefined && (typeof body.scheduledDate !== 'string' || !parseCalendarDate(body.scheduledDate)))) {
    return Response.json({ error: 'Invalid workout details' }, { status: 400 })
  }
  if (!validWorkoutGroups(body.exercises ?? [])) return Response.json({ error: 'Exercise groups must be contiguous and contain at least two exercises.' }, { status: 400 })

  // Validate enum values and numeric constraints
  for (const ex of body.exercises ?? []) {
    if (typeof ex.exerciseId !== 'string' || !ex.exerciseId || ex.exerciseId.length > 100 ||
        (ex.notes != null && (typeof ex.notes !== 'string' || ex.notes.length > 500)) ||
        (ex.order != null && (!Number.isSafeInteger(ex.order) || ex.order < 0 || ex.order > 2147483647)) ||
        (ex.targetSets != null && (!Number.isSafeInteger(ex.targetSets) || ex.targetSets < 0 || ex.targetSets > MAX_SETS_PER_EXERCISE))) {
      return Response.json({ error: 'Invalid exercise details' }, { status: 400 })
    }
    if (ex.trackingType != null && !VALID_TRACKING_TYPES.has(ex.trackingType)) {
      return Response.json({ error: `Invalid tracking type: ${ex.trackingType}` }, { status: 400 })
    }
    if (ex.restSeconds !== undefined && ex.restSeconds !== null &&
        (typeof ex.restSeconds !== 'number' || !Number.isFinite(ex.restSeconds) || !Number.isInteger(ex.restSeconds) || (ex.restSeconds < 0 || ex.restSeconds > 2147483647))) {
      return Response.json({ error: 'restSeconds must be a non-negative integer' }, { status: 400 })
    }
    if (ex.sets !== undefined && !Array.isArray(ex.sets)) {
      return Response.json({ error: 'sets must be an array' }, { status: 400 })
    }
    if ((ex.sets?.length ?? 0) > MAX_SETS_PER_EXERCISE) {
      return Response.json({ error: `An exercise cannot have more than ${MAX_SETS_PER_EXERCISE} sets` }, { status: 400 })
    }
    const seenSetNumbers = new Set<number>()
    for (const s of ex.sets ?? []) {
      if (!s || typeof s !== 'object' || Array.isArray(s)) {
        return Response.json({ error: 'Invalid set details' }, { status: 400 })
      }
      if (s.setType != null && !VALID_SET_TYPES.has(s.setType)) {
        return Response.json({ error: `Invalid set type: ${s.setType}` }, { status: 400 })
      }
      if (typeof s.setNumber !== 'number' || !Number.isFinite(s.setNumber) || !Number.isInteger(s.setNumber) || s.setNumber < 1 || s.setNumber > 2147483647) {
        return Response.json({ error: 'setNumber must be a positive integer' }, { status: 400 })
      }
      if (seenSetNumbers.has(s.setNumber)) {
        return Response.json({ error: `Duplicate setNumber ${s.setNumber} in exercise` }, { status: 400 })
      }
      seenSetNumbers.add(s.setNumber)
      if (s.targetWeightKg !== undefined && s.targetWeightKg !== null &&
          (typeof s.targetWeightKg !== 'number' || !Number.isFinite(s.targetWeightKg) || (s.targetWeightKg < 0 || s.targetWeightKg > 99999.99))) {
        return Response.json({ error: 'targetWeightKg must be a non-negative finite number' }, { status: 400 })
      }
      if (s.targetReps !== undefined && s.targetReps !== null &&
          (typeof s.targetReps !== 'number' || !Number.isFinite(s.targetReps) || !Number.isInteger(s.targetReps) || (s.targetReps < 0 || s.targetReps > 2147483647))) {
        return Response.json({ error: 'targetReps must be a non-negative integer' }, { status: 400 })
      }
      if (s.targetRepsMin !== undefined && s.targetRepsMin !== null &&
          (typeof s.targetRepsMin !== 'number' || !Number.isFinite(s.targetRepsMin) || !Number.isInteger(s.targetRepsMin) || (s.targetRepsMin < 0 || s.targetRepsMin > 2147483647))) {
        return Response.json({ error: 'targetRepsMin must be a non-negative integer' }, { status: 400 })
      }
      if (s.targetRepsMax !== undefined && s.targetRepsMax !== null &&
          (typeof s.targetRepsMax !== 'number' || !Number.isFinite(s.targetRepsMax) || !Number.isInteger(s.targetRepsMax) || (s.targetRepsMax < 0 || s.targetRepsMax > 2147483647))) {
        return Response.json({ error: 'targetRepsMax must be a non-negative integer' }, { status: 400 })
      }
      if (s.targetRepsMin != null && s.targetRepsMax != null && s.targetRepsMin > s.targetRepsMax) {
        return Response.json({ error: 'targetRepsMin cannot exceed targetRepsMax' }, { status: 400 })
      }
      if (s.targetDurationSeconds !== undefined && s.targetDurationSeconds !== null &&
          (typeof s.targetDurationSeconds !== 'number' || !Number.isFinite(s.targetDurationSeconds) || !Number.isInteger(s.targetDurationSeconds) || (s.targetDurationSeconds < 0 || s.targetDurationSeconds > 2147483647))) {
        return Response.json({ error: 'targetDurationSeconds must be a non-negative integer' }, { status: 400 })
      }
      if (s.targetDistanceM != null && !validDistanceM(s.targetDistanceM)) {
        return Response.json({ error: 'targetDistanceM must be a positive finite distance in metres' }, { status: 400 })
      }
      if (s.restSeconds !== undefined && s.restSeconds !== null &&
          (typeof s.restSeconds !== 'number' || !Number.isFinite(s.restSeconds) || !Number.isInteger(s.restSeconds) || (s.restSeconds < 0 || s.restSeconds > 2147483647))) {
        return Response.json({ error: 'restSeconds must be a non-negative integer' }, { status: 400 })
      }
    }
  }

  // Validate identity only after the complete shape/size checks above.
  const ids = (body.exercises ?? []).map(ex => ex.exerciseId)
  for (const id of ids) {
    if (!isYmvId(id) && !isCustomExerciseId(id) && !getExerciseById(id)) {
      return Response.json({ error: `Exercise ID "${id}" not found in library` }, { status: 400 })
    }
  }
  try {
    const ymvIds = ids.filter(isYmvId)
    if (ymvIds.length && !(await verifyYmvIds(ymvIds, prisma))) {
      return Response.json({ error: 'One or more YMove exercise IDs not found in catalog' }, { status: 400 })
    }
    const customIds = ids.filter(isCustomExerciseId)
    if (customIds.length && !(await verifyCustomExerciseIds(customIds, user.id))) {
      return Response.json({ error: 'One or more custom exercise IDs not found or not owned by user' }, { status: 403 })
    }
    const now = new Date()
    const isStarting = body.startNow || (!body.scheduledDate)

    const workout = await prisma.workout.create({
      data: {
        userId: user.id,
        title: body.title.trim(),
        notes: body.notes?.trim() ?? null,
        scheduledDate: body.scheduledDate ? new Date(body.scheduledDate) : now,
        status: isStarting ? 'in_progress' : 'planned',
        source: body.source ?? 'manual',
        startedAt: isStarting ? now : null,
        exercises: {
          create: (body.exercises ?? []).map((ex, idx) => ({
            exerciseId: ex.exerciseId,
            order: ex.order ?? idx,
            sequencingGroup: ex.sequencingGroup ?? null,
            trackingType: (ex.trackingType as 'strength' | 'bodyweight' | 'assisted' | 'cardio' | 'carry' | 'isometric' | 'intervals' | undefined) ?? undefined,
            notes: ex.notes ?? null,
            targetSets: ex.targetSets ?? ex.sets?.length ?? null,
            restSeconds: ex.restSeconds ?? null,
            sets: ex.sets?.length ? {
              create: ex.sets.map(s => ({
                setNumber: s.setNumber,
                setType: (s.setType as 'warmup' | 'working' | 'drop' | 'amrap' | 'failure' | undefined) ?? undefined,
                targetReps: s.targetReps ?? null,
                targetRepsMin: s.targetRepsMin ?? null,
                targetRepsMax: s.targetRepsMax ?? null,
                targetWeightKg: s.targetWeightKg ?? null,
                targetDurationSeconds: s.targetDurationSeconds ?? null,
                targetDistanceM: s.targetDistanceM ?? null,
                restSeconds: s.restSeconds ?? null,
              })),
            } : undefined,
          })),
        },
      },
      include: {
        exercises: {
          orderBy: { order: 'asc' },
          include: { sets: { orderBy: { setNumber: 'asc' } } },
        },
      },
    })

    const hydratedExercises = await Promise.all(
      workout.exercises.map(async ex => ({
        ...ex,
        exercise: await resolveExerciseMeta(ex.exerciseId, user.id, prisma),
      }))
    )
    const hydrated = { ...workout, exercises: hydratedExercises }

    return Response.json({ workout: hydrated }, { status: 201 })
  } catch {
    return Response.json({ error: 'Failed to create workout' }, { status: 500 })
  }
}
