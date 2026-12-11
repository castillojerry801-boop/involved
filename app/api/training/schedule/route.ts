import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'

export async function GET(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const month = new URL(req.url).searchParams.get('month')
  if (!month || !/^\d{4}-\d{2}$/.test(month))
    return Response.json({ error: 'month param required (YYYY-MM)' }, { status: 400 })

  const [y, m] = month.split('-').map(Number)
  if (m < 1 || m > 12) return Response.json({ error: 'Invalid month' }, { status: 400 })

  const start = new Date(Date.UTC(y, m - 1, 1))
  const end   = new Date(Date.UTC(y, m, 1))

  const workouts = await prisma.workout.findMany({
    where: { userId: user.id, scheduledDate: { gte: start, lt: end } },
    orderBy: { scheduledDate: 'asc' },
    select: { id: true, title: true, status: true, scheduledDate: true, completedAt: true, assignedById: true },
  })

  return Response.json({
    workouts: workouts.map(w => ({
      ...w,
      scheduledDate: w.scheduledDate!.toISOString().slice(0, 10),
      completedAt: w.completedAt?.toISOString() ?? null,
    })),
  })
}
