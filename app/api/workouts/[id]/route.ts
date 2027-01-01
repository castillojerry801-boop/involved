import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { getExerciseById } from '@/lib/exercises'
import { resolveExerciseMeta } from '@/lib/ymove/resolver'
import { cleanGroups, groupId } from '@/lib/training/groups'
import { sessionHasActualData } from '@/lib/training/session-history'
import { linkOrCreateHealthActivity } from '@/lib/health/link-workout'
import { deleteWorkoutWithReconciliation } from '@/lib/training/delete-workout'

type Params = { params: Promise<{ id: string }> }

async function getWorkoutForUser(workoutId: string, userId: string) {
  return prisma.workout.findFirst({
    where: { id: workoutId, userId },
    include: {
      exercises: {
        orderBy: { order: 'asc' },
        include: { sets: { orderBy: { setNumber: 'asc' } } },
      },
    },
  })
}

// ─── GET: workout detail + per-set previous session ───────────────────────────

export async function GET(_req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params

  try {
    const workout = await getWorkoutForUser(id, user.id)
    if (!workout) return Response.json({ error: 'Not found' }, { status: 404 })

    // Resolve groups only for the signed-in owner's current program session.
    const grouping = workout.programDayId && workout.status === 'in_progress' && !workout.exercises.some(ex => groupId(ex))
      ? await prisma.programExercise.findMany({
          where: { programDayId: workout.programDayId, programDay: { program: { userId: user.id } }, sequencingGroup: { startsWith: 'fit-' } },
          select: { exerciseId: true, sortOrder: true, sequencingGroup: true },
        }) : []
    const exerciseIds = workout.exercises.map(e => e.exerciseId)

    // Fetch up to 5 recent completed sessions per exercise independently (excluding this
    // workout). Per-exercise queries avoid a global take limit that could starve exercises
    // when recent sessions have no logged data (e.g. voice "complete_set" completions).
    // Filter at the DB level: only return WorkoutExercise records that have at least
    // one set with recorded actual data. This prevents voice "complete_set" sessions
    // (completed=true but all actual fields null) from exhausting the take limit.
    const priorSessionsByExercise = exerciseIds.length > 0
      ? await Promise.all(
          exerciseIds.map(exerciseId =>
            prisma.workoutExercise.findMany({
              where: {
                exerciseId,
                workout: { userId: user.id, status: 'completed', id: { not: id } },
                sets: {
                  some: {
                    OR: [
                      { actualReps: { not: null } },
                      { actualWeightKg: { not: null } },
                      { actualDurationSeconds: { not: null } },
                      { actualDistanceM: { not: null } },
                    ],
                  },
                },
              },
              include: {
                sets: { where: { completed: true }, orderBy: { setNumber: 'asc' } },
                workout: { select: { completedAt: true } },
              },
              orderBy: { workout: { completedAt: 'desc' } },
              take: 1,
            })
          )
        )
      : []

    type PreviousSession = {
      completedAt: string
      notes: string | null
      sets: Array<{
        setNumber: number
        setType: string
        actualReps: number | null
        actualWeightKg: number | null
        actualDurationSeconds: number | null
        actualDistanceM: number | null
        rpe: number | null
        rir: number | null
      }>
    }

    const previousSessions: Record<string, PreviousSession> = {}

    for (let i = 0; i < exerciseIds.length; i++) {
      const exerciseId = exerciseIds[i]
      const sessions = priorSessionsByExercise[i] ?? []
      for (const prior of sessions) {
        if (!prior.sets.length) continue
        // Only use this session if at least one set has actual logged data.
        // Sets marked complete via voice "complete_set" have completed=true but null actuals.
        if (!sessionHasActualData(prior.sets)) continue
        previousSessions[exerciseId] = {
          completedAt: prior.workout.completedAt?.toISOString() ?? '',
          notes: prior.notes,
          sets: prior.sets.map(s => ({
            setNumber: s.setNumber,
            setType: s.setType,
            actualReps: s.actualReps,
            actualWeightKg: s.actualWeightKg !== null ? Number(s.actualWeightKg) : null,
            actualDurationSeconds: s.actualDurationSeconds,
            actualDistanceM: s.actualDistanceM !== null ? Number(s.actualDistanceM) : null,
            rpe: s.rpe,
            rir: s.rir,
          })),
        }
        break  // found the first session with actual data for this exercise
      }
    }

    const hydratedExercises = await Promise.all(
      cleanGroups(workout.exercises.map(ex => ({
        ...ex,
        sequencingGroup: groupId(ex) ?? grouping.find(item => item.sortOrder === ex.order && item.exerciseId === ex.exerciseId)?.sequencingGroup ?? null,
      }))).map(async ex => ({
        ...ex,
        exercise: await resolveExerciseMeta(ex.exerciseId, user.id, prisma),
        previousSession: previousSessions[ex.exerciseId] ?? null,
      }))
    )
    const hydrated = { ...workout, exercises: hydratedExercises }

    return Response.json({ workout: hydrated })
  } catch {
    return Response.json({ error: 'Failed to load workout' }, { status: 500 })
  }
}

// ─── PATCH: update workout ────────────────────────────────────────────────────

interface PatchWorkoutBody {
  status?: 'in_progress' | 'completed' | 'skipped' | 'planned'
  title?: string
  notes?: string
  scheduledDate?: string
  durationTargetMinutes?: number | null
  hiddenFromRecent?: boolean
}

export async function PATCH(req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  const body = await req.json() as PatchWorkoutBody

  try {
    if ('hiddenFromRecent' in body && typeof body.hiddenFromRecent !== 'boolean') {
      return Response.json({ error: 'hiddenFromRecent must be a boolean' }, { status: 400 })
    }

    const existing = await getWorkoutForUser(id, user.id)
    if (!existing) return Response.json({ error: 'Not found' }, { status: 404 })

    const now = new Date()
    const updates: Record<string, unknown> = {}

    if (body.title !== undefined) updates.title = body.title.trim()
    if (body.notes !== undefined) updates.notes = body.notes.trim() || null
    if (body.scheduledDate !== undefined) updates.scheduledDate = new Date(body.scheduledDate)
    if (body.durationTargetMinutes !== undefined) updates.durationTargetMinutes = body.durationTargetMinutes
    if (typeof body.hiddenFromRecent === 'boolean') updates.hiddenFromRecent = body.hiddenFromRecent

    if (body.status === 'in_progress' && existing.status === 'planned') {
      updates.status = 'in_progress'
      updates.startedAt = now
    } else if (body.status === 'completed') {
      updates.status = 'completed'
      updates.completedAt = now
      if (existing.startedAt) {
        updates.durationSeconds = Math.round((now.getTime() - existing.startedAt.getTime()) / 1000)
      }
    } else if (body.status === 'skipped') {
      updates.status = 'skipped'
    } else if (body.status === 'planned') {
      updates.status = 'planned'
      updates.startedAt = null
      updates.completedAt = null
    }

    const updated = await prisma.workout.update({
      where: { id },
      data: updates,
    })

    // Write completed workout into health_activities so it appears on Today + Activities.
    // Non-fatal: a failure here never blocks workout completion.
    if (body.status === 'completed' && existing.status !== 'completed') {
      const durationSeconds = existing.startedAt
        ? Math.round((now.getTime() - existing.startedAt.getTime()) / 1000)
        : null
      try {
        await linkOrCreateHealthActivity({
          id: existing.id,
          userId: user.id,
          title: typeof updates.title === 'string' ? updates.title : existing.title,
          startedAt: existing.startedAt,
          completedAt: now,
          durationSeconds,
          exercises: existing.exercises.map(e => ({ trackingType: e.trackingType })),
        }, prisma)
      } catch (err) {
        console.error('[unified-activity] linkOrCreateHealthActivity failed', err)
      }
    }

    return Response.json({ workout: updated })
  } catch {
    return Response.json({ error: 'Failed to update workout' }, { status: 500 })
  }
}

// ─── DELETE ───────────────────────────────────────────────────────────────────

export async function DELETE(_req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params

  try {
    const result = await deleteWorkoutWithReconciliation(id, user.id, prisma)
    if (!result.ok) return Response.json({ error: result.error ?? 'Not found' }, { status: 404 })
    return Response.json({ success: true })
  } catch {
    return Response.json({ error: 'Failed to delete workout' }, { status: 500 })
  }
}
