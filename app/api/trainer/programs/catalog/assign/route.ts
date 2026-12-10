import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { getUserEntitlement } from '@/lib/subscription/entitlements'
import { getCatalogProgram } from '@/lib/trainer/involved-catalog'

/**
 * POST /api/trainer/programs/catalog/assign
 * Assigns a built-in Involved catalog program to a client.
 *
 * Deep-copies the static catalog definition into a new Program record owned
 * by the client. The catalog definition is never mutated; each client's copy
 * is independent. The trainer is recorded as the creator.
 */
export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const ent = await getUserEntitlement(user.id)
  if (!ent.isTrainer) return Response.json({ error: 'Trainer subscription required' }, { status: 403 })

  const body = await req.json() as { slug: string; clientId: string; name?: string; description?: string }

  if (!body.slug || !body.clientId) {
    return Response.json({ error: 'slug and clientId are required' }, { status: 400 })
  }

  const catalog = getCatalogProgram(body.slug)
  if (!catalog) {
    return Response.json({ error: 'Catalog program not found' }, { status: 404 })
  }

  // Verify active trainer-client relationship
  const rel = await prisma.trainerClientRelationship.findUnique({
    where: { trainerId_clientId: { trainerId: user.id, clientId: body.clientId } },
  })
  if (!rel || rel.status !== 'active' || rel.revokedAt) {
    return Response.json({ error: 'No active trainer-client relationship' }, { status: 403 })
  }

  const program = await prisma.program.create({
    data: {
      userId:             body.clientId,
      name:               body.name?.trim()        ?? catalog.name,
      description:        body.description?.trim() ?? catalog.description,
      isActive:           false,
      trainerCreatedById: user.id,
      days: {
        create: catalog.days.map(day => ({
          name:      day.name,
          sortOrder: day.sortOrder,
          exercises: {
            create: day.exercises.map(ex => ({
              exerciseId:   ex.exerciseId,
              sortOrder:    ex.sortOrder,
              trackingType: ex.trackingType,
              notes:        ex.notes   ?? null,
              restSeconds:  ex.restSeconds ?? null,
              sets: {
                create: ex.sets.map(s => ({
                  setNumber:    s.setNumber,
                  setType:      'working' as const,
                  targetRepsMin: s.targetRepsMin ?? null,
                  targetRepsMax: s.targetRepsMax ?? null,
                  targetWeightKg: s.targetWeightKg ?? null,
                  restSeconds:  s.restSeconds ?? null,
                })),
              },
            })),
          },
        })),
      },
    },
    include: { days: { include: { exercises: { include: { sets: true } } } } },
  })

  return Response.json({ program }, { status: 201 })
}
