import { NextRequest, NextResponse } from 'next/server'
import { getDailyNutritionLog } from '@/lib/nutrition/daily-log'
import { createClient } from '@/lib/supabase/server'

export async function GET(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const dateParam = req.nextUrl.searchParams.get('date') ?? new Date().toISOString().slice(0, 10)
  const logDate = new Date(dateParam)

  return NextResponse.json(await getDailyNutritionLog(user.id, logDate))
}
