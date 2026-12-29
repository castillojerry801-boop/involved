import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { Prisma } from '@prisma/client'
import { createGymSchema, parseGymItems } from '@/lib/training/gym-profile-input'
export type { EquipmentItemInput } from '@/lib/training/gym-profile-input'

// ─── GET: list all equipment profiles ────────────────────────────────────────

export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const profiles = await prisma.equipmentProfile.findMany({
      where: { userId: user.id },
      include: { items: { select: { equipment: true, availableWeights: true }, orderBy: { equipment: 'asc' } } },
      orderBy: [{ isActive: 'desc' }, { updatedAt: 'desc' }],
    })
    return Response.json({ profiles })
  } catch {
    return Response.json({ error: 'Failed to load profiles' }, { status: 500 })
  }
}

// ─── POST: create a profile ───────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = createGymSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: 'Invalid gym profile' }, { status: 400 })
  const body = parsed.data
  const items = parseGymItems(body)
  if (items === null) return Response.json({ error: 'Invalid equipment list' }, { status: 400 })

  try {
    const profile = await prisma.$transaction(async tx => {
    if (body.isActive) {
      await tx.equipmentProfile.updateMany({ where: { userId: user.id }, data: { isActive: false } })
    }

    return tx.equipmentProfile.create({
      data: {
        userId: user.id,
        name: body.name.trim(),
        isActive: body.isActive ?? false,
        items: {
          create: (items ?? []).map(i => ({
            equipment: i.equipment,
            availableWeights: i.availableWeights ?? Prisma.DbNull,
          })),
        },
      },
      include: { items: { select: { equipment: true, availableWeights: true }, orderBy: { equipment: 'asc' } } },
    })

    }, { isolationLevel: 'Serializable' })
    return Response.json({ profile }, { status: 201 })
  } catch {
    return Response.json({ error: 'Failed to create profile' }, { status: 500 })
  }
}
