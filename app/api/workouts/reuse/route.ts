import 'server-only'
import { z } from 'zod'
import type { Prisma } from '@prisma/client'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { cleanGroups, groupId } from '@/lib/training/groups'
import { parseCalendarDate } from '@/lib/checkins/schedule'
import { getStarterProgram } from '@/lib/training/starter-programs'
import { buildResolvedSetSpecs, resolveExercisePrescriptionForWeek } from '@/lib/training/prescription'

const sources = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('recent'), id: z.uuid() }),
  z.object({ kind: z.literal('template'), id: z.uuid() }),
  z.object({ kind: z.literal('trainer'), id: z.uuid(), dayId: z.uuid() }),
  z.object({ kind: z.literal('starter'), id: z.string().min(1), dayId: z.string().min(1) }),
])
const input = z.object({ source: sources, scheduledDate: z.string().optional() })

const sortedSets = { sets: { orderBy: { setNumber: 'asc' as const } } }
type Exercise = Prisma.WorkoutExerciseCreateWithoutWorkoutInput
type WorkoutDraft = { title: string; exercises: Exercise[]; notes?: string | null; templateId?: string }

function copyPrescription(exercises: ReadonlyArray<{
  exerciseId: string
  sequencingGroup?: string | null
  trackingType: Exercise['trackingType']
  notes: Exercise['notes']
  restSeconds: Exercise['restSeconds']
  sets: ReadonlyArray<Prisma.WorkoutSetCreateWithoutWorkoutExerciseInput>
}>): Exercise[] {
  return cleanGroups([...exercises]).map((ex, order) => ({
    exerciseId: ex.exerciseId,
    order,
    sequencingGroup: groupId(ex),
    trackingType: ex.trackingType,
    notes: ex.notes,
    restSeconds: ex.restSeconds,
    targetSets: ex.sets.length || null,
    sets: {
      create: ex.sets.map(set => ({
        setNumber: set.setNumber,
        setType: set.setType,
        targetReps: set.targetReps ?? set.targetRepsMin,
        targetRepsMin: set.targetRepsMin,
        targetRepsMax: set.targetRepsMax,
        targetWeightKg: set.targetWeightKg,
        targetDurationSeconds: set.targetDurationSeconds,
        targetDistanceM: set.targetDistanceM,
        targetRir: set.targetRir,
        restSeconds: set.restSeconds,
      })),
    },
  }))
}

async function loadDraft(source: z.infer<typeof sources>, userId: string): Promise<WorkoutDraft | null> {
  switch (source.kind) {
    case 'recent': {
      const previous = await prisma.workout.findFirst({
        where: { id: source.id, userId, status: 'completed' },
        include: { exercises: { orderBy: { order: 'asc' }, include: sortedSets } },
      })
      if (!previous) return null
      const exercises = previous.exercises.map(ex => {
        const logged = ex.sets.filter(set => set.completed)
        return {
          ...ex,
          sets: logged.length ? logged.map((set, index) => ({
            ...set,
            setNumber: index + 1,
            targetReps: set.targetRepsMin != null && set.targetRepsMax != null && set.targetRepsMin !== set.targetRepsMax ? null : set.actualReps ?? set.targetReps,
            targetRepsMin: set.targetRepsMin ?? set.targetRepsMax ?? set.actualReps,
            targetRepsMax: set.targetRepsMax ?? set.targetRepsMin ?? set.actualReps,
            targetWeightKg: set.actualWeightKg ?? set.targetWeightKg,
            targetDurationSeconds: set.actualDurationSeconds ?? set.targetDurationSeconds,
            targetDistanceM: set.actualDistanceM ?? set.targetDistanceM,
          })) : ex.sets,
        }
      })
      return { title: previous.title, exercises: copyPrescription(exercises), notes: previous.notes }
    }
    case 'template': {
      const template = await prisma.workoutTemplate.findFirst({
        where: { id: source.id, userId },
        include: { exercises: { orderBy: { sortOrder: 'asc' }, include: sortedSets } },
      })
      return template
        ? { title: template.name, exercises: copyPrescription(template.exercises), templateId: template.id }
        : null
    }
    case 'trainer': {
      const day = await prisma.trainerProgramDay.findFirst({
        where: {
          id: source.dayId,
          programId: source.id,
          program: { trainerId: userId, isArchived: false },
        },
        include: { exercises: { orderBy: { sortOrder: 'asc' }, include: sortedSets } },
      })
      return day ? { title: day.name, exercises: copyPrescription(day.exercises) } : null
    }
    case 'starter': {
      const day = getStarterProgram(source.id)?.days.find(day => day.key === source.dayId)
      if (!day) return null
      const exercises = day.exercises.map(ex => ({
        ...ex,
        sets: buildResolvedSetSpecs(resolveExercisePrescriptionForWeek(ex, 1)),
      }))
      return { title: day.name, exercises: copyPrescription(exercises) }
    }
  }
}

export async function POST(req: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = input.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: 'Invalid workout selection' }, { status: 400 })
  const { source, scheduledDate } = parsed.data
  const date = scheduledDate === undefined ? null : parseCalendarDate(scheduledDate)
  if (scheduledDate !== undefined && !date) {
    return Response.json({ error: 'Choose a valid workout date.' }, { status: 400 })
  }

  try {
    const draft = await loadDraft(source, user.id)
    if (!draft) return Response.json({ error: 'Workout source not found.' }, { status: 404 })
    if (draft.exercises.length === 0) {
      return Response.json({ error: 'This workout has no exercises to copy.' }, { status: 422 })
    }

    const now = new Date()
    const workout = await prisma.workout.create({
      data: {
        userId: user.id,
        title: draft.title,
        notes: draft.notes,
        templateId: draft.templateId,
        source: 'manual',
        status: date ? 'planned' : 'in_progress',
        scheduledDate: date ?? now,
        startedAt: date ? null : now,
        exercises: { create: draft.exercises },
      },
      select: { id: true },
    })
    return Response.json({ workoutId: workout.id }, { status: 201 })
  } catch (error) {
    console.error('[reuse-workout]', error)
    return Response.json({ error: 'Unable to create the workout. Try again.' }, { status: 500 })
  }
}
