import 'server-only'
import type { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { exercises, isCustomExerciseId } from '@/lib/exercises'
import { resolveExerciseMeta, ymvToMeta } from '@/lib/ymove/resolver'
import { rankExerciseAlternatives, isRepTracking, movementForSwap, swapMuscle } from '@/lib/training/exercise-alternatives'
import { recordedSetWhere } from '@/lib/training/swap-guard'
import { getUserPreferenceMap } from '@/lib/training/exercise-queries'

type Params = { params: Promise<{ id: string; exerciseId: string }> }

export async function GET(_req: NextRequest, { params }: Params) {
  const { data: { user } } = await (await createClient()).auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const { id: workoutId, exerciseId } = await params
  try {
    const exercise = await prisma.workoutExercise.findFirst({
      where: { id: exerciseId, workoutId, workout: { userId: user.id } },
      include: { workout: { select: { status: true, exercises: { select: { exerciseId: true } } } },
        sets: { where: recordedSetWhere, select: { id: true }, take: 1 } },
    })
    if (!exercise) return Response.json({ error: 'Not found' }, { status: 404 })
    if (!['planned', 'in_progress'].includes(exercise.workout.status) || exercise.sets.length) {
      return Response.json({ error: 'This exercise has logged sets. Add a new exercise to keep your history accurate.' }, { status: 409 })
    }
    if (exercise.sequencingGroup || !isRepTracking(exercise.trackingType) || isCustomExerciseId(exercise.exerciseId)) return Response.json({ substitutes: [], gymName: null })
    const original = await resolveExerciseMeta(exercise.exerciseId, user.id, prisma)
    if (!original || !movementForSwap(original.name)) return Response.json({ substitutes: [], gymName: null })
    const [profile, preferences] = await Promise.all([
      prisma.equipmentProfile.findFirst({
        where: { userId: user.id, isActive: true },
        orderBy: { updatedAt: 'desc' },
        select: { name: true, items: { select: { equipment: true } } },
      }),
      getUserPreferenceMap(user.id),
    ])
    const favorites = new Set<string>()
    const excluded = new Set(exercise.workout.exercises.map(row => row.exerciseId))
    for (const [id, state] of preferences) {
      if (state === 'dont_recommend') excluded.add(id)
      if (state === 'favorite') favorites.add(id)
    }
    // Production uses the YMove catalog; never recommend a hidden duplicate.
    // Only query the matching primary muscle group (bounded, not a full scan).
    const muscle = swapMuscle(original.target)
    const aliases: Record<string, string[]> = {
      chest: ['chest', 'pecs', 'pectorals'], back: ['back', 'lats', 'upper back'],
      shoulders: ['shoulders', 'delts', 'deltoids'], quads: ['quads', 'quadriceps'],
      biceps: ['biceps', 'bicep'], triceps: ['triceps', 'tricep'], calves: ['calves', 'calf'],
    }
    const candidates = process.env.YMOVE_CATALOG_ENABLED === 'true'
      ? (await prisma.ymoveExerciseCatalog.findMany({
          where: { curationStatus: { not: 'duplicate' }, primaryMuscleGroup: { in: aliases[muscle] ?? [muscle], mode: 'insensitive' } },
          select: { ymoveId: true, name: true, equipment: true, category: true, primaryMuscleGroup: true, thumbnailMediaId: true, hasVideo: true },
          orderBy: { name: 'asc' }, take: 600,
        })).map(ymvToMeta)
      : exercises
    return Response.json({
      gymName: profile?.name ?? null,
      substitutes: rankExerciseAlternatives(original, candidates, {
        equipment: profile ? profile.items.map(item => item.equipment) : null,
        excluded, favorites,
      }),
    }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch {
    return Response.json({ error: 'Could not load alternatives. Try again.' }, { status: 500 })
  }
}
