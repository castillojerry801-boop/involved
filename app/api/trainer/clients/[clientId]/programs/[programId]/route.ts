import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { getUserEntitlement } from '@/lib/subscription/entitlements'
import { resolveExerciseMeta } from '@/lib/ymove/resolver'

type Params = { params: Promise<{ clientId: string; programId: string }> }

async function authorizeTrainerProgram(trainerId: string, clientId: string, programId: string) {
  const ent = await getUserEntitlement(trainerId)
  if (!ent.isTrainer) return { error: 'Trainer subscription required', status: 403 } as const

  const rel = await prisma.trainerClientRelationship.findUnique({
    where: { trainerId_clientId: { trainerId, clientId } },
  })
  if (!rel || rel.status !== 'active' || rel.revokedAt) {
    return { error: 'No active trainer-client relationship', status: 403 } as const
  }

  const program = await prisma.program.findUnique({
    where: { id: programId },
  })
  if (!program || program.userId !== clientId) {
    return { error: 'Program not found', status: 404 } as const
  }
  if (program.trainerCreatedById !== trainerId) {
    return { error: 'You did not assign this program', status: 403 } as const
  }
  return { program } as const
}

/**
 * GET /api/trainer/clients/[clientId]/programs/[programId]
 * Full program with exercise names resolved — powers the trainer editor.
 */
export async function GET(_req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { clientId, programId } = await params
  const auth = await authorizeTrainerProgram(user.id, clientId, programId)
  if ('error' in auth) return Response.json({ error: auth.error }, { status: auth.status })

  const full = await prisma.program.findUnique({
    where: { id: programId },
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
  if (!full) return Response.json({ error: 'Program not found' }, { status: 404 })

  const days = await Promise.all(
    full.days.map(async day => ({
      ...day,
      exercises: await Promise.all(
        day.exercises.map(async ex => {
          const meta = await resolveExerciseMeta(ex.exerciseId, full.userId, prisma)
          return {
            ...ex,
            exerciseName: meta?.name ?? null,
          }
        })
      ),
    }))
  )

  const clientProfile = await prisma.profile.findUnique({
    where: { id: clientId },
    select: { displayName: true },
  })

  return Response.json({
    program: { ...full, days },
    clientName: clientProfile?.displayName ?? null,
  })
}
