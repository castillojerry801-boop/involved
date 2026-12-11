import { prisma } from '@/lib/prisma'
import { createClient } from '@/lib/supabase/server'

const active = { status: 'active', revokedAt: null } as const

export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const relationships = await prisma.trainerClientRelationship.findMany({
    where: { clientId: user.id, ...active },
    select: {
      id: true,
      nutritionSharing: { select: { relationshipId: true } },
      trainer: { select: { profile: { select: { displayName: true } } } },
    },
  })
  return Response.json(relationships.map(rel => ({
    id: rel.id,
    name: rel.trainer.profile.displayName ?? 'Your trainer',
    shared: rel.nutritionSharing !== null,
  })), { headers: { 'Cache-Control': 'private, no-store' } })
}

export async function PATCH(req: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => null)
  if (typeof body?.id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.id) || typeof body.shared !== 'boolean') {
    return Response.json({ error: 'Invalid sharing setting' }, { status: 400 })
  }

  const relationship = await prisma.trainerClientRelationship.findFirst({
    where: { id: body.id, clientId: user.id, ...active },
    select: { id: true },
  })
  if (!relationship) return Response.json({ error: 'Trainer relationship unavailable' }, { status: 404 })

  if (body.shared) {
    await prisma.trainerNutritionSharing.upsert({
      where: { relationshipId: relationship.id },
      create: { relationshipId: relationship.id },
      update: {},
    })
  } else {
    await prisma.trainerNutritionSharing.deleteMany({ where: { relationshipId: relationship.id } })
  }
  return Response.json({ shared: body.shared })
}
