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

  // Mark only the returned unread messages from the client as read.
  // Using explicit IDs prevents marking messages the recipient never saw
  // (e.g. messages older than the fetch window).
  const unreadIds = page
    .filter(m => m.senderId === clientId && m.readAt === null)
    .map(m => m.id)
  if (unreadIds.length > 0) {
    await prisma.trainerClientMessage.updateMany({
      where: { id: { in: unreadIds }, readAt: null },
      data:  { readAt: new Date() },
    })
  }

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
