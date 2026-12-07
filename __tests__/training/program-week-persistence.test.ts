import { NextRequest } from 'next/server'
import { describe, expect, it, vi } from 'vitest'
import { POST } from '@/app/api/programs/route'
import { PUT } from '@/app/api/programs/[id]/route'

const database = vi.hoisted(() => {
  const transaction = {
    program: { update: vi.fn() },
    programDay: { deleteMany: vi.fn(), create: vi.fn().mockResolvedValue({ id: 'day' }) },
    programExercise: { create: vi.fn() },
  }
  return {
    program: {
      create: vi.fn().mockResolvedValue({ id: 'program' }),
      findFirst: vi.fn().mockResolvedValue({ id: 'program', durationWeeks: 6 }),
    },
    transaction,
    $transaction: vi.fn(async work => work(transaction)),
  }
})

vi.mock('@/lib/prisma', () => ({ prisma: database }))
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'member' } } }) },
  }),
}))
vi.mock('@/lib/training/custom-exercises', () => ({ verifyCustomExerciseIds: async () => true }))
vi.mock('@/lib/ymove/resolver', () => ({
  verifyYmvIds: async () => true,
  resolveExerciseMeta: async () => null,
}))

const weeks = [{ week: 6, durationSeconds: 2100 }]
const draft = {
  name: 'Bike Endurance',
  durationWeeks: 6,
  days: [{
    name: 'Steady Ride',
    exercises: [{
      exerciseId: '0798',
      trackingType: 'cardio',
      weekProgressions: weeks,
      sets: [{ setNumber: 1, targetDurationSeconds: 1200 }],
    }],
  }],
}

describe('program week persistence', () => {
  it('saves the base duration, program length, and weekly targets for a new program', async () => {
    const response = await POST(new NextRequest('http://localhost/api/programs', {
      method: 'POST',
      body: JSON.stringify(draft),
    }))
    expect(response.status).toBe(201)
    const { data } = database.program.create.mock.lastCall![0]
    expect(data.durationWeeks).toBe(6)
    expect(data.days.create[0].exercises.create[0]).toMatchObject({
      weekProgressions: weeks,
      sets: { create: [{ targetDurationSeconds: 1200 }] },
    })
  })

  it('keeps the weekly progression when a timed exercise is swapped in a saved plan', async () => {
    const response = await PUT(new NextRequest('http://localhost/api/programs/program', {
      method: 'PUT',
      body: JSON.stringify({
        days: [{
          ...draft.days[0],
          exercises: [{ ...draft.days[0].exercises[0], exerciseId: '2331' }],
        }],
      }),
    }), { params: Promise.resolve({ id: 'program' }) })
    expect(response.status).toBe(200)
    expect(database.transaction.programExercise.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ exerciseId: '2331', weekProgressions: weeks }),
    })
  })
})
