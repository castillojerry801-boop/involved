import { beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from '@/app/api/workouts/reuse/route'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'

vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }))
vi.mock('@/lib/prisma', () => ({
  prisma: {
    workout: { findFirst: vi.fn(), create: vi.fn() },
    trainerProgramDay: { findFirst: vi.fn() },
    workoutTemplate: { findFirst: vi.fn() },
  },
}))

const userId = 'user'
const id = '41000000-0000-4000-8000-000000000001'
const dayId = '42000000-0000-4000-8000-000000000001'
const getUser = vi.fn()

function request(source: object, scheduledDate?: string) {
  return new Request('http://localhost/api/workouts/reuse', {
    method: 'POST',
    body: JSON.stringify({ source, scheduledDate }),
  })
}

beforeEach(() => {
  vi.resetAllMocks()
  getUser.mockResolvedValue({ data: { user: { id: userId } } })
  vi.mocked(createClient).mockResolvedValue({ auth: { getUser } } as never)
  vi.mocked(prisma.workout.create).mockResolvedValue({ id: 'new-workout' } as never)
})

describe('reusing workouts', () => {
  it('repeats your completed workout with fresh sets using your logged values', async () => {
    vi.mocked(prisma.workout.findFirst).mockResolvedValue({
      title: 'Legs',
      exercises: [{
        exerciseId: '0443',
        trackingType: 'strength',
        sets: [{
          setNumber: 2, setType: 'working', completed: true,
          targetReps: 8, actualReps: 12, actualWeightKg: 65,
        }],
      }],
    } as never)

    const response = await POST(request({ kind: 'recent', id }))
    expect(response.status).toBe(201)
    expect(vi.mocked(prisma.workout.findFirst)).toHaveBeenCalledWith(expect.objectContaining({
      where: { id, userId, status: 'completed' },
    }))
    const workout = vi.mocked(prisma.workout.create).mock.calls[0][0].data
    expect(workout).toMatchObject({
      userId, title: 'Legs', source: 'manual', status: 'in_progress',
      exercises: { create: [{ sets: { create: [{ setNumber: 1, targetReps: 12, targetWeightKg: 65 }] } }] },
    })
    expect(JSON.stringify(workout)).not.toContain('actualReps')
    expect(JSON.stringify(workout)).not.toContain('completed')
  })

  it('schedules an owned trainer program day without assigning it to anyone', async () => {
    vi.mocked(prisma.trainerProgramDay.findFirst).mockResolvedValue({
      name: 'Chest', exercises: [{ exerciseId: '0025', sets: [{ setNumber: 1, targetRepsMin: 8 }] }],
    } as never)
    const response = await POST(request({ kind: 'trainer', id, dayId }, '2026-12-14'))
    expect(response.status).toBe(201)
    expect(vi.mocked(prisma.trainerProgramDay.findFirst)).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: dayId, programId: id, program: { trainerId: userId, isArchived: false } },
    }))
    expect(vi.mocked(prisma.workout.create).mock.calls[0][0].data).toMatchObject({
      userId, source: 'manual', status: 'planned', startedAt: null, scheduledDate: new Date('2026-12-14'),
    })
  })

  it('starts a built-in program day without saving a new program first', async () => {
    const response = await POST(request({ kind: 'starter', id: 'dumbbell-foundations', dayId: 'day-0' }))
    expect(response.status).toBe(201)
    expect(vi.mocked(prisma.workout.create).mock.calls[0][0].data).toMatchObject({
      status: 'in_progress', title: 'Full Body A',
      exercises: { create: expect.arrayContaining([expect.objectContaining({ exerciseId: '1760' })]) },
    })
  })

  it('rejects invalid dates and unavailable sources without creating a workout', async () => {
    expect((await POST(request({ kind: 'recent', id }, '2026-02-30'))).status).toBe(400)
    vi.mocked(prisma.trainerProgramDay.findFirst).mockResolvedValue(null)
    expect((await POST(request({ kind: 'trainer', id, dayId }))).status).toBe(404)
    expect(prisma.workout.create).not.toHaveBeenCalled()
  })
})

it('retains explicit rep ranges and individual rest when repeating a session', async () => {
  vi.mocked(prisma.workout.findFirst).mockResolvedValue({
    title:'Push', exercises:[{exerciseId:'0025',trackingType:'strength',sets:[
      {setNumber:1,setType:'working',completed:true,targetRepsMin:8,targetRepsMax:12,actualReps:10,actualWeightKg:55,restSeconds:0},
    ]}],
  } as never)
  expect((await POST(request({kind:'recent',id}))).status).toBe(201)
  expect(vi.mocked(prisma.workout.create).mock.calls[0][0].data).toMatchObject({
    exercises:{create:[{sets:{create:[{targetRepsMin:8,targetRepsMax:12,targetWeightKg:55,restSeconds:0}]}}]},
  })
})
