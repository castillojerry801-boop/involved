import { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { createClient } from '@/lib/supabase/server'
import { getDailyNutritionLog } from '@/lib/nutrition/daily-log'

export async function GET(req: NextRequest, { params }: { params: Promise<{ clientId: string }> }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { clientId } = await params
  const date = req.nextUrl.searchParams.get('date') ?? ''
  const day = new Date(date)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== date) {
    return Response.json({ error: 'Choose a valid date' }, { status: 400 })
  }

  const relationship = await prisma.trainerClientRelationship.findFirst({
    where: { trainerId: user.id, clientId, status: 'active', revokedAt: null, nutritionSharing: { isNot: null } },
    select: { id: true },
  })
  if (!relationship) return Response.json({ error: 'Nutrition sharing is off for this client.' }, { status: 403 })
  return Response.json(await getDailyNutritionLog(clientId, day), { headers: { 'Cache-Control': 'private, no-store' } })
}
