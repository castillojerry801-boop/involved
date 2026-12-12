import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'

const active = { status: 'active', revokedAt: null } as const

async function getRelForUser(userId: string) {
  return prisma.trainerClientRelationship.findFirst({
    where: {
      ...active,
      OR: [{ clientId: userId }, { trainerId: userId }],
    },
    select: {
      id: true,
      clientId: true,
      measurementConsent: { select: { measurementSharing: true, trainerCanLog: true } },
    },
  })
}

export async function GET(_req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const rel = await prisma.trainerClientRelationship.findFirst({
    where: { clientId: user.id, ...active },
    select: { id: true, measurementConsent: { select: { measurementSharing: true, trainerCanLog: true } } },
  })
  if (!rel) return Response.json({ error: 'No active trainer' }, { status: 404 })

  return Response.json({
    measurementSharing: rel.measurementConsent?.measurementSharing ?? false,
    trainerCanLog:      rel.measurementConsent?.trainerCanLog      ?? false,
  })
}

export async function PATCH(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const rel = await getRelForUser(user.id)
  if (!rel) return Response.json({ error: 'No active trainer' }, { status: 404 })
  if (rel.clientId !== user.id) return Response.json({ error: 'Forbidden' }, { status: 403 })

  const body = await req.json() as { measurementSharing?: boolean; trainerCanLog?: boolean }

  const current = rel.measurementConsent ?? { measurementSharing: false, trainerCanLog: false }
  const finalSharing = typeof body.measurementSharing === 'boolean' ? body.measurementSharing : current.measurementSharing
  let finalCanLog   = typeof body.trainerCanLog    === 'boolean' ? body.trainerCanLog    : current.trainerCanLog

  // Enforce invariant: trainerCanLog requires measurementSharing
  if (body.trainerCanLog === true && !finalSharing) {
    return Response.json({ error: 'Cannot enable trainer logging without measurement sharing' }, { status: 400 })
  }
  if (!finalSharing) finalCanLog = false

  const now = new Date()
  const wasSharing = current.measurementSharing
  const grantedAt  = finalSharing && !wasSharing ? now : undefined
  const revokedAt  = !finalSharing && wasSharing  ? now : undefined

  await prisma.trainerMeasurementConsent.upsert({
    where:  { relationshipId: rel.id },
    create: { relationshipId: rel.id, measurementSharing: finalSharing, trainerCanLog: finalCanLog, grantedAt: grantedAt ?? null },
    update: {
      measurementSharing: finalSharing,
      trainerCanLog:      finalCanLog,
      ...(grantedAt ? { grantedAt, revokedAt: null } : {}),
      ...(revokedAt ? { revokedAt } : {}),
    },
  })

  return Response.json({ measurementSharing: finalSharing, trainerCanLog: finalCanLog })
}
