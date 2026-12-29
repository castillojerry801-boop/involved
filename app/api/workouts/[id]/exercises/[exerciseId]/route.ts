import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { getExerciseById, isCustomExerciseId } from '@/lib/exercises'
import { isYmvId } from '@/lib/exercises/identity'
import { verifyCustomExerciseIds } from '@/lib/training/custom-exercises'
import { verifyYmvIds, resolveExerciseMeta } from '@/lib/ymove/resolver'
import { recordedSetWhere } from '@/lib/training/swap-guard'
import { isRepTracking, replacementTrackingType } from '@/lib/training/exercise-alternatives'

type Params = { params: Promise<{ id: string; exerciseId: string }> }

// ─── PATCH: update exercise notes or substitute (change exerciseId) ───────────

export async function PATCH(req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { id: workoutId, exerciseId } = await params
  const body = await req.json().catch(() => null) as { notes?: string; newExerciseId?: string; expectedExerciseId?: string } | null
  if (!body || (body.notes !== undefined && (typeof body.notes !== 'string' || body.notes.length > 500)) || (body.newExerciseId !== undefined && (typeof body.newExerciseId !== 'string' || body.newExerciseId.length > 100 || !body.newExerciseId))) return Response.json({ error: 'Invalid exercise update' }, { status: 400 })

  try {
    const exercise = await prisma.workoutExercise.findFirst({
      where: { id: exerciseId, workoutId, workout: { userId: user.id } },
    })
    if (!exercise) return Response.json({ error: 'Not found' }, { status: 404 })

    if (body.newExerciseId !== undefined) {
      if (!isYmvId(body.newExerciseId) && !isCustomExerciseId(body.newExerciseId) && !getExerciseById(body.newExerciseId)) {
        return Response.json({ error: 'Exercise not found' }, { status: 400 })
      }
      if (!(await verifyCustomExerciseIds([body.newExerciseId], user.id))) {
        return Response.json({ error: 'Custom exercise not found' }, { status: 400 })
      }
      if (!(await verifyYmvIds([body.newExerciseId], prisma))) {
        return Response.json({ error: 'YMove exercise not found' }, { status: 400 })
      }
      if (body.expectedExerciseId !== undefined && body.expectedExerciseId !== exercise.exerciseId) {
        return Response.json({ error: 'Exercise changed. Refresh your workout before swapping.' }, { status: 409 })
      }
      if (body.newExerciseId === exercise.exerciseId) return Response.json({ exercise })
      const meta = await resolveExerciseMeta(body.newExerciseId, user.id, prisma)
      if (!meta) return Response.json({ error: 'Exercise not found' }, { status: 400 })
      const tracking = replacementTrackingType(meta)
      if (!isRepTracking(exercise.trackingType) || !isRepTracking(tracking)) {
        return Response.json({ error: 'Different tracking format. Add this exercise separately.' }, { status: 409 })
      }
      const updated = await prisma.$transaction(async tx => {
        const current = await tx.workoutExercise.findFirst({
          where: {
            id: exerciseId, workoutId, exerciseId: exercise.exerciseId,
            workout: { userId: user.id, status: { in: ['planned', 'in_progress'] } },
            sets: { none: recordedSetWhere },
          },
          include: { sets: true, workout: { select: { programDayId: true } } },
        })
        if (!current || current.sequencingGroup) return null
        if (current.workout.programDayId && await tx.programExercise.findFirst({
          where: { programDayId: current.workout.programDayId, programDay: { program: { userId: user.id } }, sortOrder: current.order, exerciseId: current.exerciseId, sequencingGroup: { startsWith: 'fit-' } }, select: { id: true },
        })) return null
        // Replace the unlogged row rather than changing its training identity.
        // A stale set-save request from another device cannot attach to the
        // replacement. Serializable isolation protects concurrent recorded data.
        const removed = await tx.workoutExercise.deleteMany({
          where: {
            id: current.id, workoutId, exerciseId: exercise.exerciseId,
            workout: { userId: user.id, status: { in: ['planned', 'in_progress'] } },
            sets: { none: recordedSetWhere },
          },
        })
        if (!removed.count) return null
        return tx.workoutExercise.create({
          data: {
            workoutId, exerciseId: body.newExerciseId!, order: current.order,
            trackingType: tracking, targetSets: current.targetSets,
            restSeconds: current.restSeconds, notes: body.notes?.trim() || null,
            sets: { create: current.sets.map(set => ({
              setNumber: set.setNumber, setType: set.setType,
              targetReps: set.targetReps, targetRepsMin: set.targetRepsMin, targetRepsMax: set.targetRepsMax,
              targetDurationSeconds: set.targetDurationSeconds, targetDistanceM: set.targetDistanceM,
              targetRir: set.targetRir, restSeconds: set.restSeconds,
            })) },
          },
        })
      }, { isolationLevel: 'Serializable' })
      if (!updated) return Response.json({ error: 'This exercise has logged sets or changed. Add a new exercise to preserve your history.' }, { status: 409 })
      return Response.json({ exercise: updated })
    }

    const updated = await prisma.workoutExercise.update({
      where: { id: exerciseId, workoutId, workout: { userId: user.id } },
      data: {
        ...(body.notes !== undefined && { notes: body.notes.trim() || null }),
      },
    })

    return Response.json({ exercise: updated })
  } catch {
    return Response.json({ error: 'Failed to update exercise' }, { status: 500 })
  }
}

// ─── DELETE: remove exercise from workout ────────────────────────────────────

export async function DELETE(_req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { id: workoutId, exerciseId } = await params

  try {
    const exercise = await prisma.workoutExercise.findFirst({
      where: { id: exerciseId, workoutId, workout: { userId: user.id } },
    })
    if (!exercise) return Response.json({ error: 'Not found' }, { status: 404 })

    await prisma.workoutExercise.delete({ where: { id: exerciseId } })
    return Response.json({ success: true })
  } catch {
    return Response.json({ error: 'Failed to remove exercise' }, { status: 500 })
  }
}
