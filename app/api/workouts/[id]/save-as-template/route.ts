import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { cleanGroups, groupId } from '@/lib/training/groups'

type Params = { params: Promise<{ id: string }> }

interface SaveAsTemplateBody {
  name?: string
}

export async function POST(req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  const body = await req.json() as SaveAsTemplateBody

  try {
    const workout = await prisma.workout.findFirst({
      where: { id, userId: user.id },
      include: {
        exercises: {
          orderBy: { order: 'asc' },
          include: { sets: { orderBy: { setNumber: 'asc' } } },
        },
      },
    })
    if (!workout) return Response.json({ error: 'Workout not found' }, { status: 404 })

    const name = body.name?.trim() || workout.title

    const template = await prisma.workoutTemplate.create({
      data: {
        userId: user.id,
        name,
        description: workout.notes?.slice(0, 500) ?? null,
        exercises: {
          create: cleanGroups(workout.exercises).map((ex, ei) => ({
            exerciseId: ex.exerciseId,
            sequencingGroup: groupId(ex),
            sortOrder: ex.order ?? ei,
            trackingType: ex.trackingType,
            notes: ex.notes,
            restSeconds: ex.restSeconds,
            sets: {
              create: ex.sets.map(s => ({
                setNumber: s.setNumber,
                setType: s.setType,
                targetRepsMin: s.targetRepsMin ?? s.targetRepsMax ?? s.targetReps ?? s.actualReps ?? null,
                targetRepsMax: s.targetRepsMax ?? s.targetRepsMin ?? s.targetReps ?? s.actualReps ?? null,
                targetWeightKg: s.targetWeightKg ?? s.actualWeightKg ?? null,
                targetDurationSeconds: s.targetDurationSeconds ?? s.actualDurationSeconds ?? null,
                targetDistanceM: s.targetDistanceM ?? s.actualDistanceM ?? null,
                restSeconds: s.restSeconds ?? ex.restSeconds ?? null,
                notes: null,
              })),
            },
          })),
        },
      },
    })

    return Response.json({ template }, { status: 201 })
  } catch {
    return Response.json({ error: 'Failed to save as template' }, { status: 500 })
  }
}
