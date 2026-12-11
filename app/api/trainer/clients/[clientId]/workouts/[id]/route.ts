import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { assertTrainerClientAccess } from '@/lib/subscription/entitlements'

type Params = { params: Promise<{ clientId: string; id: string }> }

export async function PATCH(req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { clientId, id: workoutId } = await params

  try {
    await assertTrainerClientAccess(user.id, clientId)
  } catch {
    return Response.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { scheduledDate } = await req.json() as { scheduledDate?: string }
  if (!scheduledDate || !/^\d{4}-\d{2}-\d{2}$/.test(scheduledDate))
    return Response.json({ error: 'scheduledDate (YYYY-MM-DD) required' }, { status: 400 })

  // Validate that the date is a real calendar date (e.g. reject Feb 30, Apr 31)
  const [dy, dm, dd] = scheduledDate.split('-').map(Number)
  const utcDate = new Date(Date.UTC(dy, dm - 1, dd))
  if (
    utcDate.getUTCFullYear() !== dy ||
    utcDate.getUTCMonth() + 1 !== dm ||
    utcDate.getUTCDate() !== dd
  ) return Response.json({ error: 'Invalid date' }, { status: 400 })

  // Enforce: only the assigning trainer can reschedule, only while still planned
  const existing = await prisma.workout.findFirst({
    where: { id: workoutId, userId: clientId, assignedById: user.id, status: 'planned' },
    select: { id: true },
  })
  if (!existing) return Response.json({ error: 'Workout not found or cannot be rescheduled' }, { status: 404 })

  const updated = await prisma.workout.update({
    where: { id: workoutId },
    data:  { scheduledDate: utcDate },
    select: { id: true, title: true, scheduledDate: true },
  })

  return Response.json({ workout: updated })
}
