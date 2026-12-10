import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getUserEntitlement } from '@/lib/subscription/entitlements'
import { getStarterProgram } from '@/lib/training/starter-programs'

/**
 * GET /api/trainer/programs/catalog/[slug]
 * Returns the full day/exercise/set preview for a catalog program.
 * Exercise IDs are resolved to display names server-side.
 * Requires trainer entitlement.
 */
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const ent = await getUserEntitlement(user.id)
  if (!ent.isTrainer) return Response.json({ error: 'Trainer subscription required' }, { status: 403 })

  const { slug } = await params
  const program = getStarterProgram(slug)
  if (!program) return Response.json({ error: 'Not found' }, { status: 404 })

  const days = program.days.map(day => ({
    name:    day.name,
    focus:   day.focus ?? null,
    weekday: day.weekday,
    exercises: day.exercises.map(ex => ({
      exerciseName: ex.exercise?.name ?? `Exercise #${ex.exerciseId}`,
      notes:        ex.notes || null,
      sets: ex.sets.map(s => ({
        setNumber:              s.setNumber,
        setType:                s.setType ?? 'working',
        targetRepsMin:          s.targetRepsMin ?? null,
        targetRepsMax:          s.targetRepsMax ?? null,
        targetWeightKg:         s.targetWeightKg ?? null,
        targetDurationSeconds:  s.targetDurationSeconds ?? null,
        targetDistanceM:        s.targetDistanceM ?? null,
        restSeconds:            s.restSeconds ?? null,
      })),
    })),
  }))

  return Response.json({ slug, name: program.name, days })
}
