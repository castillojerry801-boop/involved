import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'

async function getActiveRelationship(clientId: string) {
  return prisma.trainerClientRelationship.findFirst({
    where: { clientId, trainerId: { not: clientId }, status: 'active', revokedAt: null },
    select: { id: true, trainerId: true },
  })
}

export async function GET(_req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const rel = await getActiveRelationship(user.id)
  if (!rel) return Response.json({ error: 'No active trainer' }, { status: 404 })

  const [intake, trainerProfile] = await Promise.all([
    prisma.trainerClientIntake.findUnique({ where: { relationshipId: rel.id } }),
    prisma.trainerProfile.findUnique({
      where: { userId: rel.trainerId },
      include: { profile: { select: { displayName: true } } },
    }),
  ])

  return Response.json({
    intake: intake ?? null,
    trainerName: trainerProfile?.profile?.displayName ?? null,
  })
}

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const rel = await getActiveRelationship(user.id)
  if (!rel) return Response.json({ error: 'No active trainer' }, { status: 404 })

  const body = await req.json() as {
    intro?: string
    goals?: string[]
    trainingExperience?: string
    equipment?: string[]
    availableDays?: number[]
    movementsToAvoid?: string
    startingWeightKg?: number | null
    measurements?: Record<string, number> | null
    submit?: boolean
  }

  const data = {
    trainerId:          rel.trainerId,
    clientId:           user.id,
    intro:              body.intro?.trim() ?? undefined,
    goals:              body.goals ?? [],
    trainingExperience: body.trainingExperience ?? undefined,
    equipment:          body.equipment ?? [],
    availableDays:      body.availableDays ?? [],
    movementsToAvoid:   body.movementsToAvoid?.trim() ?? undefined,
    startingWeightKg:   body.startingWeightKg ?? undefined,
    measurements:       body.measurements ?? undefined,
    ...(body.submit ? { submittedAt: new Date() } : {}),
  }

  const intake = await prisma.trainerClientIntake.upsert({
    where:  { relationshipId: rel.id },
    create: { relationshipId: rel.id, ...data },
    update: data,
  })

  return Response.json({ intake })
}
