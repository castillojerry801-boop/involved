import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'

async function getActiveRel(clientId: string) {
  return prisma.trainerClientRelationship.findFirst({
    where: { clientId, status: 'active', revokedAt: null },
    select: { id: true, trainerId: true },
  })
}

export async function GET(_req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const rel = await getActiveRel(user.id)
  if (!rel) return Response.json({ schedule: null, upcoming: null, past: [] })

  const schedule = await prisma.checkInSchedule.findUnique({
    where: { relationshipId: rel.id },
  })

  const checkIns = await prisma.checkIn.findMany({
    where: { relationshipId: rel.id },
    orderBy: { dueDate: 'desc' },
  })

  const upcoming = checkIns.find(c => c.status === 'submitted' || (c.status === 'scheduled' && schedule?.pausedAt === null)) ?? null
  const past = checkIns.filter(c => c.status === 'reviewed' || c.status === 'skipped')

  return Response.json({ schedule, upcoming, past })
}

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const rel = await getActiveRel(user.id)
  if (!rel) return Response.json({ error: 'No active trainer' }, { status: 404 })

  const body = await req.json() as {
    checkInId?: unknown
    wentWell?: unknown
    gotInTheWay?: unknown
    wantsHelpWith?: unknown
  }

  if (typeof body.checkInId !== 'string') {
    return Response.json({ error: 'checkInId required' }, { status: 400 })
  }

  const updated = await prisma.checkIn.updateMany({
    where: {
      id: body.checkInId, clientId: user.id, relationshipId: rel.id, status: 'scheduled',
      schedule: { pausedAt: null },
    },
    data: {
      status: 'submitted',
      submittedAt: new Date(),
      wentWell:      typeof body.wentWell      === 'string' ? body.wentWell.trim()      || null : null,
      gotInTheWay:   typeof body.gotInTheWay   === 'string' ? body.gotInTheWay.trim()   || null : null,
      wantsHelpWith: typeof body.wantsHelpWith === 'string' ? body.wantsHelpWith.trim() || null : null,
    },
  })

  if (!updated.count) return Response.json({ error: 'Check-in is no longer open' }, { status: 409 })
  return Response.json({ submitted: true }, { status: 201 })
}
