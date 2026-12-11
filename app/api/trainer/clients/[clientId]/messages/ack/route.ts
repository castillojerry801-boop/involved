import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { assertTrainerClientAccess } from '@/lib/subscription/entitlements'

type Params = { params: Promise<{ clientId: string }> }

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

  const { messageIds } = await req.json() as { messageIds?: unknown }
  if (!Array.isArray(messageIds) || messageIds.length === 0) {
    return Response.json({ error: 'messageIds must be a non-empty array' }, { status: 400 })
  }
  if (!messageIds.every((id): id is string => typeof id === 'string')) {
    return Response.json({ error: 'messageIds must be strings' }, { status: 400 })
  }

  const thread = await prisma.trainerClientThread.findUnique({
    where:  { trainerId_clientId: { trainerId: user.id, clientId } },
    select: { id: true },
  })
  if (!thread) return Response.json({ acknowledged: 0 })

  const { count } = await prisma.trainerClientMessage.updateMany({
    where: {
      id:       { in: messageIds },
      threadId: thread.id,
      senderId: clientId,  // only mark messages the client sent
      readAt:   null,
    },
    data: { readAt: new Date() },
  })

  return Response.json({ acknowledged: count })
}
