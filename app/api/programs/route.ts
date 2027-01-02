import 'server-only'
import { validDistanceM } from '@/lib/training/distance'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { getExerciseById, isCustomExerciseId } from '@/lib/exercises'
import { isYmvId } from '@/lib/exercises/identity'
import { verifyCustomExerciseIds } from '@/lib/training/custom-exercises'
import { verifyYmvIds } from '@/lib/ymove/resolver'
import { validProgramWeeks } from '@/lib/training/program-week-schema'
import type { PersistedWeekProgression } from '@/lib/training/prescription'

// ─── GET: list user's programs ────────────────────────────────────────────────

export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const programs = await prisma.program.findMany({
      where: { userId: user.id },
      include: {
        days: {
          orderBy: { sortOrder: 'asc' },
          include: {
            exercises: {
              orderBy: { sortOrder: 'asc' },
              select: { exerciseId: true, trackingType: true },
            },
          },
        },
      },
      orderBy: [{ isActive: 'desc' }, { updatedAt: 'desc' }],
    })
    return Response.json({ programs })
  } catch {
    return Response.json({ error: 'Failed to load programs' }, { status: 500 })
  }
}

// ─── POST: create a program ───────────────────────────────────────────────────

interface CreateProgramBody {
  name: string
  description?: string
  durationWeeks?: number
  days?: Array<{
    name: string
    weekday?: number
    focus?: string
    sortOrder?: number
    exercises?: Array<{
      exerciseId: string
      sortOrder?: number
      trackingType?: string
      notes?: string
      restSeconds?: number
      sequencingGroup?: string | null
      sequencingMode?: string | null
      weekProgressions?: PersistedWeekProgression[]
      sets?: Array<{
        setNumber: number
        setType?: string
        targetRepsMin?: number
        targetRepsMax?: number
        targetWeightKg?: number
        targetDurationSeconds?: number
        targetDistanceM?: number
        targetRir?: number
        restSeconds?: number
        notes?: string
      }>
    }>
  }>
}

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json() as CreateProgramBody
  if (!body.name?.trim()) return Response.json({ error: 'Name is required' }, { status: 400 })
  if (!validProgramWeeks(body.durationWeeks, (body.days ?? []).flatMap(day => day.exercises ?? []))) {
    return Response.json({ error: 'Invalid weekly targets' }, { status: 400 })
  }

  if ((body.days ?? []).flatMap(day => day.exercises ?? []).some(ex => (ex.sets ?? []).some(s => s.targetDistanceM != null && !validDistanceM(s.targetDistanceM)))) {
    return Response.json({ error: 'Invalid target distance' }, { status: 400 })
  }

  // Validate all exercise IDs up front — syntax + ExerciseDB catalog
  for (const day of body.days ?? []) {
    for (const ex of day.exercises ?? []) {
      if (!isYmvId(ex.exerciseId) && !isCustomExerciseId(ex.exerciseId) && !getExerciseById(ex.exerciseId)) {
        return Response.json({ error: `Exercise "${ex.exerciseId}" not found` }, { status: 400 })
      }
    }
  }
  // DB-validate ymv: IDs against catalog
  const allExIds = (body.days ?? []).flatMap(d => (d.exercises ?? []).map(e => e.exerciseId))
  if (!(await verifyCustomExerciseIds(allExIds, user.id))) {
    return Response.json({ error: 'One or more custom exercises not found' }, { status: 400 })
  }
  const ymvIds = allExIds.filter(isYmvId)
  if (ymvIds.length > 0 && !(await verifyYmvIds(ymvIds, prisma))) {
    return Response.json({ error: 'One or more YMove exercise IDs not found in catalog' }, { status: 400 })
  }

  try {
    const program = await prisma.program.create({
      data: {
        userId: user.id,
        name: body.name.trim(),
        description: body.description?.trim() ?? null,
        durationWeeks: body.durationWeeks ?? null,
        days: {
          create: (body.days ?? []).map((day, di) => ({
            name: day.name,
            weekday: day.weekday ?? null,
            focus: day.focus?.trim() ?? null,
            sortOrder: day.sortOrder ?? di,
            exercises: {
              create: (day.exercises ?? []).map((ex, ei) => ({
                exerciseId: ex.exerciseId,
                sortOrder: ex.sortOrder ?? ei,
                trackingType: (ex.trackingType as 'strength' | 'bodyweight' | 'assisted' | 'cardio' | 'carry' | 'isometric' | 'intervals') ?? 'strength',
                notes: ex.notes ?? null,
                restSeconds: ex.restSeconds ?? null,
                sequencingGroup: typeof ex.sequencingGroup === 'string' ? ex.sequencingGroup.slice(0,40) : null,
                sequencingMode: typeof ex.sequencingMode === 'string' ? ex.sequencingMode.slice(0,40) : null,
                weekProgressions: ex.weekProgressions?.map(target => ({ ...target })),
                sets: {
                  create: (ex.sets ?? []).map(s => ({
                    setNumber: s.setNumber,
                    setType: (s.setType as 'warmup' | 'working' | 'amrap' | 'drop' | 'failure') ?? 'working',
                    targetRepsMin: s.targetRepsMin ?? null,
                    targetRepsMax: s.targetRepsMax ?? null,
                    targetWeightKg: s.targetWeightKg ?? null,
                    targetDurationSeconds: s.targetDurationSeconds ?? null,
                    targetDistanceM: s.targetDistanceM ?? null,
                    targetRir: s.targetRir ?? null,
                    restSeconds: s.restSeconds ?? null,
                    notes: s.notes ?? null,
                  })),
                },
              })),
            },
          })),
        },
      },
      include: {
        days: {
          orderBy: { sortOrder: 'asc' },
          include: {
            exercises: {
              orderBy: { sortOrder: 'asc' },
              include: { sets: { orderBy: { setNumber: 'asc' } } },
            },
          },
        },
      },
    })

    return Response.json({ program }, { status: 201 })
  } catch {
    return Response.json({ error: 'Failed to create program' }, { status: 500 })
  }
}
