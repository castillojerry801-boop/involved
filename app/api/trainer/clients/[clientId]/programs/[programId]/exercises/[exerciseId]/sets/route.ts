import 'server-only'
import { validTrainerSetTargets } from '@/lib/trainer/athletic-prescription'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { getUserEntitlement } from '@/lib/subscription/entitlements'
import type { SetType } from '@prisma/client'

type Params = { params: Promise<{ clientId: string; programId: string; exerciseId: string }> }

interface SetInput {
  setNumber:              number
  setType?:               SetType
  targetRepsMin?:         number | null
  targetRepsMax?:         number | null
  targetWeightKg?:        number | null
  targetWeightPercent?: number | null
  targetDurationSeconds?: number | null
  targetDistanceM?:       number | null
  targetRir?:             number | null
  restSeconds?:           number | null
  notes?:                 string | null
}

/**
 * PUT /api/trainer/clients/[clientId]/programs/[programId]/exercises/[exerciseId]/sets
 *
 * Replaces the set targets for one exercise in a client's assigned program.
 * Requires:
 *   - Trainer entitlement
 *   - Active trainer-client relationship
 *   - The program was assigned to this client by this trainer
 *   - The ProgramExercise belongs to the specified program
 *
 * WorkoutSet rows (actual logged results) are independent and unaffected.
 */
export async function PUT(req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const ent = await getUserEntitlement(user.id)
  if (!ent.isTrainer) return Response.json({ error: 'Trainer subscription required' }, { status: 403 })

  const { clientId, programId, exerciseId } = await params

  // Verify active relationship
  const rel = await prisma.trainerClientRelationship.findUnique({
    where: { trainerId_clientId: { trainerId: user.id, clientId } },
  })
  if (!rel || rel.status !== 'active' || rel.revokedAt) {
    return Response.json({ error: 'No active trainer-client relationship' }, { status: 403 })
  }

  // Verify trainer assigned this program
  const program = await prisma.program.findUnique({ where: { id: programId } })
  if (!program || program.userId !== clientId) {
    return Response.json({ error: 'Program not found' }, { status: 404 })
  }
  if (program.trainerCreatedById !== user.id) {
    return Response.json({ error: 'You did not assign this program' }, { status: 403 })
  }

  // Verify this exercise belongs to the program
  const exercise = await prisma.programExercise.findUnique({
    where: { id: exerciseId },
    include: { programDay: { select: { programId: true } } },
  })
  if (!exercise || exercise.programDay.programId !== programId) {
    return Response.json({ error: 'Exercise not found in this program' }, { status: 404 })
  }

  const { sets } = await req.json() as { sets: SetInput[] }
  if (!Array.isArray(sets) || sets.length === 0) {
    return Response.json({ error: 'sets must be a non-empty array' }, { status: 400 })
  }

  if (!validTrainerSetTargets(sets)) return Response.json({ error: 'Invalid distance or duration targets' }, { status: 400 })

  // Replace sets atomically — delete existing, create new.
  // WorkoutSet has no FK to ProgramSet so logged results are unaffected.
  const updated = await prisma.$transaction(async tx => {
    await tx.programSet.deleteMany({ where: { programExerciseId: exerciseId } })
    await tx.programSet.createMany({
      data: sets.map(s => ({
        programExerciseId:     exerciseId,
        setNumber:             s.setNumber,
        setType:               s.setType ?? 'working',
        targetRepsMin:         s.targetRepsMin ?? null,
        targetRepsMax:         s.targetRepsMax ?? null,
        targetWeightKg:        s.targetWeightKg != null ? String(s.targetWeightKg) : null,
        targetWeightPercent: s.targetWeightPercent ?? null,
        targetDurationSeconds: s.targetDurationSeconds ?? null,
        targetDistanceM:       s.targetDistanceM != null ? String(s.targetDistanceM) : null,
        targetRir:             s.targetRir ?? null,
        restSeconds:           s.restSeconds ?? null,
        notes:                 s.notes ?? null,
      })),
    })
    return tx.programExercise.findUnique({
      where: { id: exerciseId },
      include: { sets: { orderBy: { setNumber: 'asc' } } },
    })
  })

  return Response.json({ exercise: updated }, { status: 200 })
}
