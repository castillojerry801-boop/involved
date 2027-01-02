import 'server-only'
import { validTrainerProgramTargets } from '@/lib/trainer/athletic-prescription'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { resolveExerciseMeta } from '@/lib/ymove/resolver'
import { resolveTrackingType } from '@/lib/trainer/normalize-exercise'
import type { SetType } from '@prisma/client'

type Params = { params: Promise<{ id: string }> }

export async function GET(_req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params

  const program = await prisma.trainerProgram.findUnique({
    where: { id },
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
      _count: { select: { assignments: true } },
    },
  })

  if (!program || program.trainerId !== user.id) {
    return Response.json({ error: 'Not found' }, { status: 404 })
  }

  // Resolve exercise names — supports exercisedb, ymove, and custom IDs
  const enrichedDays = await Promise.all(
    program.days.map(async day => ({
      ...day,
      exercises: await Promise.all(
        day.exercises.map(async ex => ({
          ...ex,
          exerciseName: (await resolveExerciseMeta(ex.exerciseId, user.id, prisma))?.name ?? null,
        }))
      ),
    }))
  )
  const enriched = { ...program, days: enrichedDays }

  return Response.json({ program: enriched })
}

// ─── PATCH ────────────────────────────────────────────────────────────────────
// Two modes:
//   • Field-only (no `days`): update name/description/isArchived/level/weeks
//   • Full replace (with `days`): atomically replace all days, exercises, sets
//     while keeping the same template ID and all client assignments intact.

interface DayInput {
  name:      string
  sortOrder: number
  exercises: Array<{
    exerciseId:   string
    sortOrder:    number
    trackingType: string
    notes?:       string | null
    restSeconds?: number | null
    sets: Array<{
      setNumber:             number
      setType?:              string
      targetRepsMin?:        number | null
      targetRepsMax?:        number | null
      targetWeightKg?:       number | null
      targetWeightPercent?:  number | null
      targetDurationSeconds?: number | null
      targetDistanceM?:      number | null
      targetRir?:            number | null
      restSeconds?:          number | null
      notes?:                string | null
    }>
  }>
}

export async function PATCH(req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  const body = await req.json() as {
    name?:            string
    description?:     string | null
    isArchived?:      boolean
    level?:           string | null
    durationWeeks?:   number | null
    sessionsPerWeek?: number | null
    days?:            DayInput[]
  }

  const program = await prisma.trainerProgram.findUnique({ where: { id } })
  if (!program || program.trainerId !== user.id) {
    return Response.json({ error: 'Not found' }, { status: 404 })
  }

  // ── Full replace: atomically swap days/exercises/sets ───────────────────────
  if (body.days !== undefined) {
    if (!body.name?.trim() && body.name !== undefined) {
      return Response.json({ error: 'name cannot be empty' }, { status: 400 })
    }

    if (!validTrainerProgramTargets(body.days)) return Response.json({ error: 'Invalid distance or duration targets' }, { status: 400 })

    await prisma.$transaction(async tx => {
      // deleteMany cascades → TrainerProgramExercise → TrainerProgramSet
      await tx.trainerProgramDay.deleteMany({ where: { programId: id } })

      await tx.trainerProgram.update({
        where: { id },
        data: {
          ...(body.name        !== undefined ? { name:            body.name!.trim() }  : {}),
          ...(body.description !== undefined ? { description:     body.description }   : {}),
          ...(body.level       !== undefined ? { level:           body.level as never } : {}),
          ...(body.durationWeeks   !== undefined ? { durationWeeks:   body.durationWeeks }   : {}),
          ...(body.sessionsPerWeek !== undefined ? { sessionsPerWeek: body.sessionsPerWeek } : {}),
        },
      })

      for (const day of body.days!) {
        await tx.trainerProgramDay.create({
          data: {
            programId: id,
            name:      day.name,
            sortOrder: day.sortOrder,
            exercises: {
              create: day.exercises.map(ex => ({
                exerciseId:   ex.exerciseId,
                sortOrder:    ex.sortOrder,
                trackingType: resolveTrackingType(ex.trackingType, ex.exerciseId) as never,
                notes:        ex.notes ?? null,
                restSeconds:  ex.restSeconds ?? null,
                sets: {
                  create: ex.sets.map(s => ({
                    setNumber:             s.setNumber,
                    setType:               (s.setType ?? 'working') as SetType,
                    targetRepsMin:         s.targetRepsMin ?? null,
                    targetRepsMax:         s.targetRepsMax ?? null,
                    targetWeightKg:        s.targetWeightKg ?? null,
                    targetWeightPercent:   s.targetWeightPercent ?? null,
                    targetDurationSeconds: s.targetDurationSeconds ?? null,
                    targetDistanceM:       s.targetDistanceM ?? null,
                    targetRir:             s.targetRir ?? null,
                    restSeconds:           s.restSeconds ?? null,
                    notes:                 s.notes ?? null,
                  })),
                },
              })),
            },
          },
        })
      }
    })

    const updated = await prisma.trainerProgram.findUnique({
      where:   { id },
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
        _count: { select: { assignments: true } },
      },
    })
    return Response.json({ program: updated })
  }

  // ── Field-only update (soft archive, name rename, etc.) ─────────────────────
  const updated = await prisma.trainerProgram.update({
    where: { id },
    data: {
      ...(body.name        !== undefined ? { name:        body.name }        : {}),
      ...(body.description !== undefined ? { description: body.description } : {}),
      ...(body.isArchived  !== undefined ? { isArchived:  body.isArchived }  : {}),
      ...(body.level       !== undefined ? { level:       body.level as never } : {}),
      ...(body.durationWeeks   !== undefined ? { durationWeeks:   body.durationWeeks }   : {}),
      ...(body.sessionsPerWeek !== undefined ? { sessionsPerWeek: body.sessionsPerWeek } : {}),
    },
  })

  return Response.json({ program: updated })
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params

  const program = await prisma.trainerProgram.findUnique({ where: { id } })
  if (!program || program.trainerId !== user.id) {
    return Response.json({ error: 'Not found' }, { status: 404 })
  }

  // Soft-delete: archive rather than hard delete, since assignments reference the template
  await prisma.trainerProgram.update({
    where: { id },
    data:  { isArchived: true },
  })

  return Response.json({ ok: true })
}
