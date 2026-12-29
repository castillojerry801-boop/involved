import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { getExerciseById } from '@/lib/exercises'
import { isYmvId } from '@/lib/exercises/identity'
import { validWorkoutGroups } from '@/lib/training/groups'
import { resolveExerciseMeta, verifyYmvIds } from '@/lib/ymove/resolver'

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

  if (!validWorkoutGroups(body.exercises ?? [])) return Response.json({ error: 'Exercise groups must be contiguous and contain at least two exercises.' }, { status: 400 })

  // Validate exercise IDs — syntax + ExerciseDB catalog
  for (const ex of body.exercises ?? []) {
    if (!isYmvId(ex.exerciseId) && !getExerciseById(ex.exerciseId)) {
      return Response.json(
        { error: `Exercise ID "${ex.exerciseId}" not found in library` },
        { status: 400 }
      )
    }
  }
  // DB-validate ymv: IDs against catalog (syntax check is not enough)
  const ymvIds = (body.exercises ?? []).map(e => e.exerciseId).filter(isYmvId)
  if (ymvIds.length > 0 && !(await verifyYmvIds(ymvIds, prisma))) {
    return Response.json({ error: 'One or more YMove exercise IDs not found in catalog' }, { status: 400 })
  }

  // Validate enum values
  for (const ex of body.exercises ?? []) {
    if (ex.trackingType && !VALID_TRACKING_TYPES.has(ex.trackingType)) {
      return Response.json({ error: `Invalid tracking type: ${ex.trackingType}` }, { status: 400 })
    }
    for (const s of ex.sets ?? []) {
      if (s.setType && !VALID_SET_TYPES.has(s.setType)) {
        return Response.json({ error: `Invalid set type: ${s.setType}` }, { status: 400 })
      }
    }
  }

  try {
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
