import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { assertTrainerClientAccess } from '@/lib/subscription/entitlements'

type Params = { params: Promise<{ clientId: string }> }

async function upsertThread(trainerId: string, clientId: string) {
  return prisma.trainerClientThread.upsert({
    where:  { trainerId_clientId: { trainerId, clientId } },
    create: { trainerId, clientId },
    update: {},
  })
}

export async function GET(req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { clientId } = await params

  try {
    await assertTrainerClientAccess(user.id, clientId)
  } catch {
    return Response.json({ error: 'Forbidden' }, { status: 403 })
  }

  const before = new URL(req.url).searchParams.get('before')
  const thread = await upsertThread(user.id, clientId)

  // Fetch newest 100 (desc then reverse) so the latest messages are always visible.
  // Read acknowledgement is handled separately via POST .../ack.
  const raw = await prisma.trainerClientMessage.findMany({
    where: {
      threadId: thread.id,
      ...(before ? { createdAt: { lt: new Date(before) } } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take:    101,
  })

  const hasMore = raw.length > 100
  const page = raw.slice(0, 100).reverse()

  return Response.json({ messages: page, threadId: thread.id, myId: user.id, hasMore })
}

export async function POST(req: NextRequest, { params }: Params) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const { clientId } = await params

  try {
    await assertTrainerClientAccess(user.id, clientId)
  } catch {
    return Response.json({ error: 'Forbidden' }, { status: 403 })
  }

  const { body } = await req.json() as { body?: string }
  if (!body?.trim()) return Response.json({ error: 'body is required' }, { status: 400 })

  const thread = await upsertThread(user.id, clientId)

  const message = await prisma.trainerClientMessage.create({
    data: { threadId: thread.id, senderId: user.id, body: body.trim() },
  })

  return Response.json({ message }, { status: 201 })
}
