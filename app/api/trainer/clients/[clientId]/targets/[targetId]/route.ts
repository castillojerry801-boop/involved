import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { assertTrainerClientAccess } from '@/lib/subscription/entitlements'

type Params = { params: Promise<{ clientId: string; targetId: string }> }

export async function PATCH(req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { clientId, targetId } = await params

  try {
    await assertTrainerClientAccess(user.id, clientId)
  } catch {
    return Response.json({ error: 'Forbidden' }, { status: 403 })
  }

  const existing = await prisma.trainerClientTarget.findFirst({
    where: { id: targetId, clientId, trainerId: user.id },
  })
  if (!existing) return Response.json({ error: 'Not found' }, { status: 404 })

  const { value } = await req.json() as { value?: unknown }
  if (typeof value !== 'number' || !isFinite(value) || value <= 0) {
    return Response.json({ error: 'Value must be a positive number' }, { status: 400 })
  }

  const updated = await prisma.trainerClientTarget.update({
    where: { id: targetId },
    data:  { targetValue: value },
  })

  return Response.json({ target: updated })
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { clientId, targetId } = await params

  try {
    await assertTrainerClientAccess(user.id, clientId)
  } catch {
    return Response.json({ error: 'Forbidden' }, { status: 403 })
  }

  const existing = await prisma.trainerClientTarget.findFirst({
    where: { id: targetId, clientId, trainerId: user.id },
  })
  if (!existing) return Response.json({ error: 'Not found' }, { status: 404 })

  await prisma.trainerClientTarget.delete({ where: { id: targetId } })

  return new Response(null, { status: 204 })
}
