import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { assertTrainerClientAccess } from '@/lib/subscription/entitlements'
import { parseCalendarDate, VALID_CADENCES } from '@/lib/checkins/schedule'
import { CheckInCadence } from '@prisma/client'

type Params = { params: Promise<{ clientId: string }> }

async function getActiveRel(trainerId: string, clientId: string) {
  return prisma.trainerClientRelationship.findUnique({
    where: { trainerId_clientId: { trainerId, clientId } },
    select: { id: true },
  })
}

export async function GET(_req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { clientId } = await params
  try { await assertTrainerClientAccess(user.id, clientId) }
  catch { return Response.json({ error: 'Forbidden' }, { status: 403 }) }

  const rel = await getActiveRel(user.id, clientId)
  if (!rel) return Response.json({ schedule: null })

  const schedule = await prisma.checkInSchedule.findUnique({
    where: { relationshipId: rel.id },
    include: {
      checkIns: {
        where: { status: 'scheduled' },
        orderBy: { dueDate: 'asc' },
        take: 1,
      },
    },
  })

  return Response.json({ schedule: schedule ?? null })
}

export async function POST(req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { clientId } = await params
  try { await assertTrainerClientAccess(user.id, clientId) }
  catch { return Response.json({ error: 'Forbidden' }, { status: 403 }) }

  const body = await req.json() as { firstDueDate?: unknown; cadence?: unknown }
  const dueDate = parseCalendarDate(String(body.firstDueDate ?? ''))
  if (!dueDate) return Response.json({ error: 'Invalid firstDueDate' }, { status: 400 })
  if (!VALID_CADENCES.includes(body.cadence as CheckInCadence)) {
    return Response.json({ error: 'Invalid cadence' }, { status: 400 })
  }
  const cadence = body.cadence as CheckInCadence

  const rel = await getActiveRel(user.id, clientId)
  if (!rel) return Response.json({ error: 'Relationship not found' }, { status: 404 })

  const result = await prisma.$transaction(async tx => {
    const schedule = await tx.checkInSchedule.upsert({
      where: { relationshipId: rel.id },
      create: { relationshipId: rel.id, trainerId: user.id, clientId, cadence, nextDueDate: dueDate },
      update: {},
    })
    const checkIn = await tx.checkIn.upsert({
      where: { scheduleId_dueDate: { scheduleId: schedule.id, dueDate: schedule.nextDueDate } },
      create: { scheduleId: schedule.id, relationshipId: rel.id, trainerId: user.id, clientId, dueDate: schedule.nextDueDate },
      update: {},
    })
    return { schedule, checkIn }
  })
  return Response.json(result, { status: 201 })
}

export async function PATCH(req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { clientId } = await params
  try { await assertTrainerClientAccess(user.id, clientId) }
  catch { return Response.json({ error: 'Forbidden' }, { status: 403 }) }

  const rel = await getActiveRel(user.id, clientId)
  if (!rel) return Response.json({ error: 'Not found' }, { status: 404 })

  const schedule = await prisma.checkInSchedule.findUnique({ where: { relationshipId: rel.id } })
  if (!schedule) return Response.json({ error: 'No schedule' }, { status: 404 })

  const body = await req.json() as { nextDueDate?: unknown; paused?: unknown }

  const updateData: { nextDueDate?: Date; pausedAt?: Date | null } = {}

  if (typeof body.paused === 'boolean') {
    updateData.pausedAt = body.paused ? new Date() : null
  }

  const nextDueDate = body.nextDueDate === undefined ? undefined : parseCalendarDate(String(body.nextDueDate))
  if (nextDueDate === null) return Response.json({ error: 'Invalid nextDueDate' }, { status: 400 })

  const updated = await prisma.$transaction(async tx => {
    await tx.checkInSchedule.update({ where: { id: schedule.id }, data: { updatedAt: new Date() } })
    if (nextDueDate) {
      const occupied = await tx.checkIn.findUnique({
        where: { scheduleId_dueDate: { scheduleId: schedule.id, dueDate: nextDueDate } },
      })
      if (occupied?.status === 'submitted' || occupied?.status === 'reviewed') return null
    }
    const saved = await tx.checkInSchedule.update({
      where: { id: schedule.id },
      data: { ...updateData, ...(nextDueDate ? { nextDueDate } : {}) },
    })
    if (nextDueDate) {
      const destination = await tx.checkIn.upsert({
        where: { scheduleId_dueDate: { scheduleId: saved.id, dueDate: nextDueDate } },
        create: { scheduleId: saved.id, relationshipId: rel.id, trainerId: user.id, clientId, dueDate: nextDueDate },
        update: {},
      })
      await tx.checkIn.updateMany({
        where: { scheduleId: saved.id, status: 'scheduled', id: { not: destination.id } },
        data: { status: 'skipped' },
      })
      if (destination.status === 'skipped') {
        await tx.checkIn.update({ where: { id: destination.id }, data: { status: 'scheduled' } })
      }
    }
    return saved
  })
  if (!updated) return Response.json({ error: 'This date already has a submitted check-in' }, { status: 409 })
  return Response.json({ schedule: updated })
}
