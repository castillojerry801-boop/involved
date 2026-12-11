import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'

async function getActiveTrainerId(clientId: string): Promise<string | null> {
  const rel = await prisma.trainerClientRelationship.findFirst({
    where:  { clientId, status: 'active', revokedAt: null },
    select: { trainerId: true },
  })
  return rel?.trainerId ?? null
}

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const trainerId = await getActiveTrainerId(user.id)
  if (!trainerId) return Response.json({ error: 'No active trainer' }, { status: 404 })

  const { messageIds } = await req.json() as { messageIds?: unknown }
  if (!Array.isArray(messageIds) || messageIds.length === 0) {
    return Response.json({ error: 'messageIds must be a non-empty array' }, { status: 400 })
  }
  if (!messageIds.every((id): id is string => typeof id === 'string')) {
    return Response.json({ error: 'messageIds must be strings' }, { status: 400 })
  }

  const thread = await prisma.trainerClientThread.findUnique({
    where:  { trainerId_clientId: { trainerId, clientId: user.id } },
    select: { id: true },
  })
  if (!thread) return Response.json({ acknowledged: 0 })

  const { count } = await prisma.trainerClientMessage.updateMany({
    where: {
      id:       { in: messageIds },
      threadId: thread.id,
      senderId: trainerId,  // only mark messages the trainer sent
      readAt:   null,
    },
    data: { readAt: new Date() },
  })

  return Response.json({ acknowledged: count })
}
