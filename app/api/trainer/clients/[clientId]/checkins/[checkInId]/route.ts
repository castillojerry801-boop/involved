import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { assertTrainerClientAccess } from '@/lib/subscription/entitlements'
import { nextDueDateAfter } from '@/lib/checkins/schedule'

type Params = { params: Promise<{ clientId: string; checkInId: string }> }

export async function PATCH(req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { clientId, checkInId } = await params
  try { await assertTrainerClientAccess(user.id, clientId) }
  catch { return Response.json({ error: 'Forbidden' }, { status: 403 }) }

  const checkIn = await prisma.checkIn.findUnique({
    where: { id: checkInId },
    include: { schedule: true },
  })
  if (!checkIn || checkIn.trainerId !== user.id || checkIn.clientId !== clientId) {
    return Response.json({ error: 'Not found' }, { status: 404 })
  }

  const body = await req.json() as { reviewed?: unknown }
  if (body.reviewed !== true) return Response.json({ error: 'reviewed:true required' }, { status: 400 })

  const updated = await prisma.$transaction(async tx => {
    const { schedule } = checkIn
    // Serialize review and schedule changes against the same row.
    const currentSchedule = await tx.checkInSchedule.update({
      where: { id: schedule.id },
      data: { updatedAt: new Date() },
    })
    const result = await tx.checkIn.updateMany({
      where: { id: checkInId, trainerId: user.id, clientId, status: 'submitted' },
      data: { status: 'reviewed', reviewedAt: new Date(), reviewedByUserId: user.id },
    })
    if (!result.count) return false

    const nextDate = nextDueDateAfter(checkIn.dueDate, currentSchedule.cadence)
    const pending = await tx.checkIn.findFirst({ where: { scheduleId: schedule.id, status: 'scheduled' } })
    if (nextDate && !pending) {
      const next = await tx.checkIn.upsert({
        where: { scheduleId_dueDate: { scheduleId: schedule.id, dueDate: nextDate } },
        create: { scheduleId: schedule.id, relationshipId: checkIn.relationshipId, trainerId: user.id, clientId, dueDate: nextDate },
        update: {},
      })
      await tx.checkInSchedule.update({ where: { id: schedule.id }, data: { nextDueDate: nextDate } })
    }
    return true
  })
  if (!updated) return Response.json({ error: 'Only submitted check-ins can be reviewed' }, { status: 409 })
  return Response.json({ reviewed: true })
}
