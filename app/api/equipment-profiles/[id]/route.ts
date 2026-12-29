import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { getExerciseIdsForEquipment, type Exercise } from '@/lib/exercises'
import { filterExercises } from '@/lib/exercises'
import { Prisma } from '@prisma/client'
import { patchGymSchema, parseGymItems } from '@/lib/training/gym-profile-input'

type Params = { params: Promise<{ id: string }> }

// ─── GET: profile detail + compatible exercises summary ───────────────────────

export async function GET(_req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  try {
    const profile = await prisma.equipmentProfile.findFirst({
      where: { id, userId: user.id },
      include: { items: { select: { equipment: true, availableWeights: true }, orderBy: { equipment: 'asc' } } },
    })
    if (!profile) return Response.json({ error: 'Not found' }, { status: 404 })

    const equipmentList = profile.items.map(i => i.equipment)
    const allowedIds = getExerciseIdsForEquipment(equipmentList)
    const compatibleExercises = filterExercises({ allowedIds, limit: 200 })

    return Response.json({
      profile,
      stats: {
        totalCompatible: compatibleExercises.length,
        byBodyPart: groupByField(compatibleExercises, 'bodyPart'),
      },
    })
  } catch {
    return Response.json({ error: 'Failed to load profile' }, { status: 500 })
  }
}

function groupByField(exercises: Exercise[], field: keyof Exercise): Record<string, number> {
  const result: Record<string, number> = {}
  for (const ex of exercises) {
    const val = String(ex[field])
    result[val] = (result[val] ?? 0) + 1
  }
  return result
}

// ─── PATCH: update name / equipment list / isActive ──────────────────────────

export async function PATCH(req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  const parsed = patchGymSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: 'Invalid gym update' }, { status: 400 })
  const body = parsed.data
  const items = parseGymItems(body)
  if (items === null) return Response.json({ error: 'Invalid equipment list' }, { status: 400 })

  try {
    const profile = await prisma.$transaction(async tx => {
    const existing = await tx.equipmentProfile.findFirst({ where: { id, userId: user.id } })
    if (!existing) return null

    if (body.isActive) {
      await tx.equipmentProfile.updateMany({ where: { userId: user.id }, data: { isActive: false } })
    }

    const itemsUpdate: Prisma.EquipmentProfileUpdateInput['items'] | undefined = items === undefined ? undefined : {
      deleteMany: {},
      create: items.map(i => ({ equipment: i.equipment, availableWeights: i.availableWeights ?? Prisma.DbNull })),
    }

    return tx.equipmentProfile.update({
      where: { id, userId: user.id },
      data: {
        ...(body.name !== undefined && { name: body.name.trim() }),
        ...(body.isActive !== undefined && { isActive: body.isActive }),
        ...(itemsUpdate !== undefined && { items: itemsUpdate }),
      },
      include: { items: { select: { equipment: true, availableWeights: true }, orderBy: { equipment: 'asc' } } },
    })

    }, { isolationLevel: 'Serializable' })
    if (!profile) return Response.json({ error: 'Not found' }, { status: 404 })
    return Response.json({ profile })
  } catch {
    return Response.json({ error: 'Failed to update profile' }, { status: 500 })
  }
}

// ─── DELETE ───────────────────────────────────────────────────────────────────

export async function DELETE(_req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await params
  try {
    const existing = await prisma.equipmentProfile.findFirst({ where: { id, userId: user.id } })
    if (!existing) return Response.json({ error: 'Not found' }, { status: 404 })

    await prisma.equipmentProfile.delete({ where: { id, userId: user.id } })
    return Response.json({ success: true })
  } catch {
    return Response.json({ error: 'Failed to delete profile' }, { status: 500 })
  }
}
