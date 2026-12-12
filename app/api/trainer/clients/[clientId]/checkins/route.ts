import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { assertTrainerClientAccess } from '@/lib/subscription/entitlements'

type Params = { params: Promise<{ clientId: string }> }

export async function GET(_req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { clientId } = await params
  try { await assertTrainerClientAccess(user.id, clientId) }
  catch { return Response.json({ error: 'Forbidden' }, { status: 403 }) }

  const rel = await prisma.trainerClientRelationship.findUnique({
    where: { trainerId_clientId: { trainerId: user.id, clientId } },
    select: { id: true },
  })
  if (!rel) return Response.json({ checkIns: [] })

  const checkIns = await prisma.checkIn.findMany({
    where: { relationshipId: rel.id },
    orderBy: { dueDate: 'desc' },
  })

  return Response.json({ checkIns })
}
