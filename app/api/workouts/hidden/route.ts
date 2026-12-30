import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import {
  getHiddenWorkoutPage,
  parseHiddenWorkoutCursor,
  parseHiddenWorkoutTake,
} from '@/lib/training/hidden-workouts'

export async function GET(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { searchParams } = req.nextUrl
  const take = parseHiddenWorkoutTake(searchParams.get('take'))
  const rawCursor = searchParams.get('cursor')
  const cursor = rawCursor === null ? null : parseHiddenWorkoutCursor(rawCursor)
  if (take === null || (rawCursor !== null && cursor === null)) {
    return Response.json({ error: 'Invalid pagination parameters' }, { status: 400 })
  }

  try {
    const page = await getHiddenWorkoutPage(user.id, take, cursor)
    return Response.json(page, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch {
    return Response.json({ error: 'Failed to load hidden workouts' }, { status: 500 })
  }
}
