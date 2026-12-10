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

async function upsertThread(trainerId: string, clientId: string) {
  return prisma.trainerClientThread.upsert({
    where:  { trainerId_clientId: { trainerId, clientId } },
    create: { trainerId, clientId },
    update: {},
  })
}

export async function GET(_req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const trainerId = await getActiveTrainerId(user.id)
  if (!trainerId) return Response.json({ error: 'No active trainer' }, { status: 404 })

  const thread = await upsertThread(trainerId, user.id)

  const messages = await prisma.trainerClientMessage.findMany({
    where:   { threadId: thread.id },
    orderBy: { createdAt: 'asc' },
    take:    100,
  })

  // Mark all messages sent by the trainer as read now that the client has opened the thread
  await prisma.trainerClientMessage.updateMany({
    where: { threadId: thread.id, senderId: trainerId, readAt: null },
    data:  { readAt: new Date() },
  })

  return Response.json({ messages, threadId: thread.id, myId: user.id })
}

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const trainerId = await getActiveTrainerId(user.id)
  if (!trainerId) return Response.json({ error: 'No active trainer' }, { status: 404 })

  const { body } = await req.json() as { body?: string }
  if (!body?.trim()) return Response.json({ error: 'body is required' }, { status: 400 })

  const thread = await upsertThread(trainerId, user.id)

  const message = await prisma.trainerClientMessage.create({
    data: { threadId: thread.id, senderId: user.id, body: body.trim() },
  })

  return Response.json({ message }, { status: 201 })
}
