import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'

// GET  /api/training/progression/config
// PATCH /api/training/progression/config

export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const config = await prisma.progressionConfig.findUnique({
      where: { userId: user.id },
      select: { paused: true, pausedExerciseIds: true, defaultIncrementKg: true },
    })

    return Response.json({
      paused:              config?.paused ?? false,
      pausedExerciseIds:   config?.pausedExerciseIds ?? [],
      defaultIncrementKg:  config?.defaultIncrementKg != null
        ? Number(config.defaultIncrementKg)
        : null,
    })
  } catch {
    return Response.json({ error: 'Failed to load progression config' }, { status: 500 })
  }
}

export async function PATCH(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  if (typeof body !== 'object' || body === null) {
    return Response.json({ error: 'Invalid request body' }, { status: 400 })
  }

  const patch = body as Record<string, unknown>

  // Validate fields
  const update: {
    paused?: boolean
    pausedExerciseIds?: string[]
    defaultIncrementKg?: number | null
    updatedAt: Date
  } = { updatedAt: new Date() }

  if ('paused' in patch) {
    if (typeof patch.paused !== 'boolean') {
      return Response.json({ error: 'paused must be a boolean' }, { status: 400 })
    }
    update.paused = patch.paused
  }

  if ('pausedExerciseIds' in patch) {
    if (!Array.isArray(patch.pausedExerciseIds) || !patch.pausedExerciseIds.every(id => typeof id === 'string')) {
      return Response.json({ error: 'pausedExerciseIds must be an array of strings' }, { status: 400 })
    }
    update.pausedExerciseIds = patch.pausedExerciseIds as string[]
  }

  if ('defaultIncrementKg' in patch) {
    const v = patch.defaultIncrementKg
    if (v !== null && (typeof v !== 'number' || !isFinite(v) || v <= 0 || v > 50)) {
      return Response.json({ error: 'defaultIncrementKg must be a positive number up to 50 kg, or null' }, { status: 400 })
    }
    update.defaultIncrementKg = v as number | null
  }

  try {
    await prisma.progressionConfig.upsert({
      where:  { userId: user.id },
      create: {
        userId: user.id,
        paused:             update.paused             ?? false,
        pausedExerciseIds:  update.pausedExerciseIds  ?? [],
        defaultIncrementKg: update.defaultIncrementKg ?? null,
      },
      update,
    })

    return Response.json({ ok: true })
  } catch {
    return Response.json({ error: 'Failed to update progression config' }, { status: 500 })
  }
}
