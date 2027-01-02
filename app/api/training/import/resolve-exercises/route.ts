/**
 * POST /api/training/import/resolve-exercises
 *
 * Body: { names: string[] }
 *
 * Matches exercise names (from a CSV export) to Involved exercise IDs using
 * the YMove catalog and the user's custom exercises.
 *
 * Returns:
 *   { matches: { [sourceName]: ExerciseMatchResult } }
 *
 * kind "exact"/"alias" → single candidate; "ambiguous" → multiple candidates
 * for user selection; "none" → no match found. Callers should surface
 * ambiguous results as a picker rather than auto-selecting.
 * No database writes.
 */

import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { matchExerciseNames, type ExerciseMatchResult } from '@/lib/importers/exercise-matcher'

const MAX_NAMES = 500

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: 'Invalid JSON body.' }, { status: 400 })
  }

  if (!body || typeof body !== 'object' || !Array.isArray((body as { names?: unknown }).names)) {
    return Response.json({ error: 'Body must be { names: string[] }.' }, { status: 400 })
  }

  const rawNames = (body as { names: unknown[] }).names
  if (rawNames.length > MAX_NAMES) {
    return Response.json({ error: `Too many names (max ${MAX_NAMES}).` }, { status: 400 })
  }

  if (rawNames.some(n => typeof n !== 'string' || !n.trim() || n.length > 200)) return Response.json({ error: 'Invalid exercise name.' }, { status: 400 })
  const names = rawNames as string[]

  const matchMap = await matchExerciseNames(names, user.id, prisma)

  const matches: Record<string, ExerciseMatchResult> = Object.create(null)
  for (const [sourceName, result] of matchMap) {
    matches[sourceName] = result
  }

  return Response.json({ matches })
}
