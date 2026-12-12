import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'

async function getActiveRel(clientId: string) {
  return prisma.trainerClientRelationship.findFirst({
    where: { clientId, status: 'active', revokedAt: null },
    select: { id: true, measurementSharing: true, trainerCanLog: true },
  })
}

export async function GET(_req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const rel = await getActiveRel(user.id)
  if (!rel) return Response.json({ error: 'No active trainer' }, { status: 404 })

  return Response.json({ measurementSharing: rel.measurementSharing, trainerCanLog: rel.trainerCanLog })
}

export async function PATCH(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const rel = await getActiveRel(user.id)
  if (!rel) return Response.json({ error: 'No active trainer' }, { status: 404 })

  const body = await req.json() as { measurementSharing?: boolean; trainerCanLog?: boolean }

  const update: { measurementSharing?: boolean; trainerCanLog?: boolean } = {}
  if (typeof body.measurementSharing === 'boolean') update.measurementSharing = body.measurementSharing
  if (typeof body.trainerCanLog === 'boolean') update.trainerCanLog = body.trainerCanLog

  // If turning off sharing, also turn off trainerCanLog
  if (update.measurementSharing === false) update.trainerCanLog = false

  const updated = await prisma.trainerClientRelationship.update({
    where: { id: rel.id },
    data: update,
    select: { measurementSharing: true, trainerCanLog: true },
  })

  return Response.json(updated)
}
