import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { createTrainerProgram } from '@/lib/trainer/programs'
import { getUserEntitlement } from '@/lib/subscription/entitlements'
import { getExerciseById } from '@/lib/exercises'

const VALID_TRACKING_TYPES = new Set([
  'strength', 'bodyweight', 'assisted', 'cardio', 'carry', 'isometric', 'intervals',
])

const LEGACY_TRACKING_MAP: Record<string, string> = {
  reps:     'strength',
  weight:   'strength',
  time:     'isometric',
  duration: 'isometric',
  distance: 'cardio',
}

function resolveTrackingType(raw: string | undefined, exerciseId: string): string {
  if (raw && VALID_TRACKING_TYPES.has(raw)) return raw

  const meta = getExerciseById(exerciseId)
  if (meta) {
    if (meta.bodyPart?.toLowerCase() === 'cardio') return 'cardio'
    if (meta.equipment?.toLowerCase().includes('body weight')) return 'bodyweight'
  }

  if (raw && LEGACY_TRACKING_MAP[raw]) return LEGACY_TRACKING_MAP[raw]

  return 'strength'
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function normalizeBody(body: any) {
  return {
    ...body,
    days: (body.days ?? []).map((day: Record<string, unknown>) => ({
      ...day,
      exercises: ((day.exercises as Record<string, unknown>[]) ?? []).map(ex => ({
        ...ex,
        trackingType: resolveTrackingType(
          ex.trackingType as string | undefined,
          ex.exerciseId as string,
        ),
      })),
    })),
  }
}

export async function GET(_req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const ent = await getUserEntitlement(user.id)
  if (!ent.isTrainer) return Response.json({ error: 'Trainer subscription required' }, { status: 403 })

  const programs = await prisma.trainerProgram.findMany({
    where:   { trainerId: user.id, isArchived: false },
    include: {
      days: {
        orderBy: { sortOrder: 'asc' },
        include: {
          exercises: {
            orderBy: { sortOrder: 'asc' },
            include: { sets: { orderBy: { setNumber: 'asc' } } },
          },
        },
      },
      _count: { select: { assignments: true } },
    },
    orderBy: { createdAt: 'desc' },
  })

  return Response.json({ programs })
}

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const ent = await getUserEntitlement(user.id)
  if (!ent.isTrainer) return Response.json({ error: 'Trainer subscription required' }, { status: 403 })

  const body = await req.json()

  if (!body.name?.trim()) {
    return Response.json({ error: 'name is required' }, { status: 400 })
  }

  try {
    const program = await createTrainerProgram(user.id, normalizeBody(body))
    return Response.json({ program }, { status: 201 })
  } catch (err) {
    console.error('trainer/programs POST:', err)
    return Response.json({ error: 'Failed to create program' }, { status: 500 })
  }
}
