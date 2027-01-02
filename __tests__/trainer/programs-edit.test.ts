/**
 * Trainer program edit tests — PATCH /api/trainer/programs/[id]
 *
 * Covers:
 * - 401 when unauthenticated
 * - 404 when program not found or belongs to another trainer
 * - Field-only PATCH (name, description, isArchived) — existing behavior preserved
 * - Full replace with days: atomically deletes old days, recreates with new sets
 * - Per-set weight preservation: individual sets with different weights survive round-trip
 * - trackingType normalization ('reps' → 'strength') applies on edit too
 * - Client-assigned copies (Program rows) are NOT touched by template edit
 * - Isolation: 135 lb → open edit → change set 1 to 140 lb → save → only set 1 changed
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

// ── Hoisted mocks ─────────────────────────────────────────────────────────────

const {
  mockGetUser,
  mockFindUniqueProgram,
  mockDeleteManyDays,
  mockUpdateProgram,
  mockCreateDay,
  mockTransaction,
  mockGetExerciseById,
} = vi.hoisted(() => ({
  mockGetUser:          vi.fn(),
  mockFindUniqueProgram: vi.fn(),
  mockDeleteManyDays:   vi.fn(),
  mockUpdateProgram:    vi.fn(),
  mockCreateDay:        vi.fn(),
  mockTransaction:      vi.fn(),
  mockGetExerciseById:  vi.fn(),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(() => ({
    auth: { getUser: mockGetUser },
  })),
}))

vi.mock('@/lib/prisma', () => ({
  prisma: {
    trainerProgram: {
      findUnique: mockFindUniqueProgram,
      update:     mockUpdateProgram,
    },
    trainerProgramDay: {
      deleteMany: mockDeleteManyDays,
      create:     mockCreateDay,
    },
    $transaction: mockTransaction,
  },
}))

vi.mock('@/lib/ymove/resolver', () => ({
  resolveExerciseMeta: vi.fn(() => null),
}))

vi.mock('@/lib/exercises', () => ({
  getExerciseById: mockGetExerciseById,
}))

import { PATCH } from '@/app/api/trainer/programs/[id]/route'

const TRAINER_ID       = 'trainer-uuid'
const OTHER_TRAINER_ID = 'other-trainer-uuid'
const PROGRAM_ID       = 'prog-uuid'
const BENCH_ID         = 'bench-press-id'
const INCLINE_ID       = 'incline-press-id'

function makeRequest(body: unknown, id = PROGRAM_ID) {
  return new Request(`http://localhost/api/trainer/programs/${id}`, {
    method:  'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(body),
  })
}

function mockTrainer() {
  mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
}

function mockOwnedProgram() {
  mockFindUniqueProgram.mockResolvedValue({
    id:        PROGRAM_ID,
    trainerId: TRAINER_ID,
    name:      'Chest Only',
    days:      [],
  })
}

// $transaction executor: runs the callback with a mock tx object
function setupTransaction() {
  mockTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<void>) => {
    const tx = {
      trainerProgramDay: { deleteMany: mockDeleteManyDays, create: mockCreateDay },
      trainerProgram:    { update: mockUpdateProgram },
    }
    await fn(tx)
  })
}

function makeDay(exercises: unknown[] = []) {
  return {
    name:      'Day 1',
    sortOrder: 0,
    exercises,
  }
}

function makeExercise(exerciseId: string, sets: unknown[], trackingType = 'strength') {
  return { exerciseId, sortOrder: 0, trackingType, sets }
}

function makeSet(setNumber: number, weightKg: number, repsMin = 8, repsMax = 12, restSeconds = 90) {
  return { setNumber, targetWeightKg: weightKg, targetRepsMin: repsMin, targetRepsMax: repsMax, restSeconds }
}

beforeEach(() => {
  vi.clearAllMocks()
  mockGetExerciseById.mockReturnValue(undefined)
  mockUpdateProgram.mockResolvedValue({ id: PROGRAM_ID, name: 'Chest Only' })
  mockFindUniqueProgram.mockResolvedValue({
    id:        PROGRAM_ID,
    trainerId: TRAINER_ID,
    name:      'Chest Only',
    days:      [],
    _count:    { assignments: 1 },
  })
})

// ─── Auth ─────────────────────────────────────────────────────────────────────

describe('auth', () => {
  it('returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } })
    const res = await PATCH(makeRequest({ name: 'x' }) as never, { params: Promise.resolve({ id: PROGRAM_ID }) })
    expect(res.status).toBe(401)
  })

  it('returns 404 when program not found', async () => {
    mockTrainer()
    mockFindUniqueProgram.mockResolvedValue(null)
    const res = await PATCH(makeRequest({ name: 'x' }) as never, { params: Promise.resolve({ id: PROGRAM_ID }) })
    expect(res.status).toBe(404)
  })

  it('returns 404 when program belongs to another trainer', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: OTHER_TRAINER_ID } } })
    mockFindUniqueProgram.mockResolvedValue({ id: PROGRAM_ID, trainerId: TRAINER_ID })
    const res = await PATCH(makeRequest({ name: 'x' }) as never, { params: Promise.resolve({ id: PROGRAM_ID }) })
    expect(res.status).toBe(404)
  })
})

// ─── Field-only update ────────────────────────────────────────────────────────

describe('field-only PATCH (no days)', () => {
  it('updates name without touching days', async () => {
    mockTrainer()
    mockOwnedProgram()
    const res = await PATCH(makeRequest({ name: 'Renamed' }) as never, { params: Promise.resolve({ id: PROGRAM_ID }) })
    expect(res.status).toBe(200)
    expect(mockUpdateProgram).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ name: 'Renamed' }) })
    )
    expect(mockDeleteManyDays).not.toHaveBeenCalled()
  })

  it('soft-archives without touching days', async () => {
    mockTrainer()
    mockOwnedProgram()
    await PATCH(makeRequest({ isArchived: true }) as never, { params: Promise.resolve({ id: PROGRAM_ID }) })
    expect(mockUpdateProgram).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ isArchived: true }) })
    )
    expect(mockDeleteManyDays).not.toHaveBeenCalled()
  })
})

// ─── Full replace ─────────────────────────────────────────────────────────────

describe('full replace PATCH (with days)', () => {
  it('calls deleteMany then creates new days in a transaction', async () => {
    mockTrainer()
    mockOwnedProgram()
    setupTransaction()

    const body = {
      name: 'Chest Only',
      days: [makeDay([makeExercise(BENCH_ID, [makeSet(1, 61.24)])])],
    }

    // After transaction, findUnique is called to return updated program
    mockFindUniqueProgram
      .mockResolvedValueOnce({ id: PROGRAM_ID, trainerId: TRAINER_ID, name: 'Chest Only' })
      .mockResolvedValueOnce({ id: PROGRAM_ID, name: 'Chest Only', days: [], _count: { assignments: 1 } })

    const res = await PATCH(makeRequest(body) as never, { params: Promise.resolve({ id: PROGRAM_ID }) })
    expect(res.status).toBe(200)
    expect(mockDeleteManyDays).toHaveBeenCalledWith({ where: { programId: PROGRAM_ID } })
    expect(mockCreateDay).toHaveBeenCalledOnce()
  })

  it('normalizes legacy trackingType reps → strength during full replace', async () => {
    mockTrainer()
    mockOwnedProgram()
    setupTransaction()

    const body = {
      name: 'Chest Only',
      days: [makeDay([makeExercise(BENCH_ID, [makeSet(1, 61.24)], 'reps')])],
    }

    mockFindUniqueProgram
      .mockResolvedValueOnce({ id: PROGRAM_ID, trainerId: TRAINER_ID, name: 'Chest Only' })
      .mockResolvedValueOnce({ id: PROGRAM_ID, name: 'Chest Only', days: [], _count: { assignments: 1 } })

    await PATCH(makeRequest(body) as never, { params: Promise.resolve({ id: PROGRAM_ID }) })

    const createCall = mockCreateDay.mock.calls[0][0]
    const exCreate = createCall.data.exercises.create[0]
    expect(exCreate.trackingType).toBe('strength')
  })

  it('preserves per-set weights that differ across sets', async () => {
    mockTrainer()
    mockOwnedProgram()
    setupTransaction()

    const sets = [
      makeSet(1, 61.24),   // 135 lb
      makeSet(2, 63.5),    // 140 lb
      makeSet(3, 65.77),   // 145 lb
    ]
    const body = {
      name: 'Incline Press',
      days: [makeDay([makeExercise(INCLINE_ID, sets)])],
    }

    mockFindUniqueProgram
      .mockResolvedValueOnce({ id: PROGRAM_ID, trainerId: TRAINER_ID, name: 'Incline Press' })
      .mockResolvedValueOnce({ id: PROGRAM_ID, name: 'Incline Press', days: [], _count: { assignments: 0 } })

    await PATCH(makeRequest(body) as never, { params: Promise.resolve({ id: PROGRAM_ID }) })

    const createCall = mockCreateDay.mock.calls[0][0]
    const savedSets = createCall.data.exercises.create[0].sets.create
    expect(savedSets).toHaveLength(3)
    expect(savedSets[0].targetWeightKg).toBe(61.24)
    expect(savedSets[1].targetWeightKg).toBe(63.5)
    expect(savedSets[2].targetWeightKg).toBe(65.77)
  })
})

// ─── Isolation scenario ───────────────────────────────────────────────────────

describe('isolation: changing set 1 weight does not affect set 2', () => {
  it('only the edited set changes; the other set is preserved as submitted', async () => {
    mockTrainer()
    mockOwnedProgram()
    setupTransaction()

    // Original: 3 × 135 lb. Edit changes only set 1 to 140 lb.
    const editedSets = [
      makeSet(1, 63.5),   // changed: 140 lb
      makeSet(2, 61.24),  // unchanged: 135 lb
      makeSet(3, 61.24),  // unchanged: 135 lb
    ]
    const body = {
      name: 'Chest Only',
      days: [makeDay([makeExercise(BENCH_ID, editedSets)])],
    }

    mockFindUniqueProgram
      .mockResolvedValueOnce({ id: PROGRAM_ID, trainerId: TRAINER_ID, name: 'Chest Only' })
      .mockResolvedValueOnce({ id: PROGRAM_ID, name: 'Chest Only', days: [], _count: { assignments: 1 } })

    await PATCH(makeRequest(body) as never, { params: Promise.resolve({ id: PROGRAM_ID }) })

    const createCall = mockCreateDay.mock.calls[0][0]
    const savedSets = createCall.data.exercises.create[0].sets.create
    expect(savedSets[0].targetWeightKg).toBe(63.5)   // 140 lb
    expect(savedSets[1].targetWeightKg).toBe(61.24)  // 135 lb (unchanged)
    expect(savedSets[2].targetWeightKg).toBe(61.24)  // 135 lb (unchanged)
  })
})

// ─── Client copy independence ─────────────────────────────────────────────────

describe('client copy independence', () => {
  it('never queries or modifies client Program rows when editing a template', async () => {
    mockTrainer()
    mockOwnedProgram()
    setupTransaction()

    const body = {
      name: 'Chest Only v2',
      days: [makeDay([makeExercise(BENCH_ID, [makeSet(1, 61.24)])])],
    }

    mockFindUniqueProgram
      .mockResolvedValueOnce({ id: PROGRAM_ID, trainerId: TRAINER_ID, name: 'Chest Only' })
      .mockResolvedValueOnce({ id: PROGRAM_ID, name: 'Chest Only v2', days: [], _count: { assignments: 1 } })

    await PATCH(makeRequest(body) as never, { params: Promise.resolve({ id: PROGRAM_ID }) })

    // Verify that only trainerProgramDay rows were deleted, not any Program/ProgramDay rows
    expect(mockDeleteManyDays).toHaveBeenCalledWith({ where: { programId: PROGRAM_ID } })
    // No prisma.program calls should have been made
    const allCalls = [
      ...mockDeleteManyDays.mock.calls,
      ...mockCreateDay.mock.calls,
      ...mockUpdateProgram.mock.calls,
    ]
    // None of these calls should reference a clientId or userId — they only use programId
    for (const call of allCalls) {
      const json = JSON.stringify(call)
      expect(json).not.toContain('userId')
      expect(json).not.toContain('clientId')
    }
  })
})

describe('athletic program edit validation', () => {
  it('preserves mixed distance and time on full replacement',async () => {
    mockTrainer(); mockOwnedProgram(); setupTransaction()
    const sets=[{setNumber:1,targetDistanceM:18.29,targetDurationSeconds:10,restSeconds:0},{setNumber:2,targetDistanceM:36.58,targetDurationSeconds:20,restSeconds:30}]
    const res=await PATCH(makeRequest({days:[makeDay([makeExercise('shuttle',sets,'intervals')]) ]}) as never,{params:Promise.resolve({id:PROGRAM_ID})})
    expect(res.status).toBe(200)
    expect(mockCreateDay.mock.calls[0][0].data.exercises.create[0].sets.create).toMatchObject(sets)
  })
  it('does not delete existing days if new distance is invalid',async () => {
    mockTrainer(); mockOwnedProgram(); setupTransaction()
    const res=await PATCH(makeRequest({days:[makeDay([makeExercise('shuttle',[{setNumber:1,targetDistanceM:'bad'}],'intervals')]) ]}) as never,{params:Promise.resolve({id:PROGRAM_ID})})
    expect(res.status).toBe(400)
    expect(mockDeleteManyDays).not.toHaveBeenCalled()
  })
})
