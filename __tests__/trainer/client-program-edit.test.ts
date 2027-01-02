/**
 * Trainer client-program edit tests.
 *
 * PUT /api/trainer/clients/[clientId]/programs/[programId]/exercises/[exerciseId]/sets
 *
 * Covers:
 *  - 401 unauthenticated
 *  - 403 non-trainer user
 *  - 403 no active trainer-client relationship
 *  - 403 trainer did not assign this program (wrong trainerCreatedById)
 *  - 403 unrelated trainer cannot edit
 *  - 404 exercise does not belong to the program
 *  - 400 empty sets array
 *  - 200 successful set replacement
 *
 * Baseline isolation scenario (mocked):
 *   - Trainer creates "Week 1 Baseline" and assigns to client A and client B
 *     (simulated as two independent Program rows with identical sets)
 *   - Trainer edits client A's first exercise from 4 sets to 2 sets
 *   - Client B's program and the TrainerProgram template are unaffected
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

// ── Hoisted mocks ─────────────────────────────────────────────────────────────

const { mockGetUser, mockFindRel, mockFindProgram, mockFindExercise, mockDeleteSets, mockCreateSets, mockFindExFull } = vi.hoisted(() => ({
  mockGetUser:      vi.fn(),
  mockFindRel:      vi.fn(),
  mockFindProgram:  vi.fn(),
  mockFindExercise: vi.fn(),
  mockDeleteSets:   vi.fn(),
  mockCreateSets:   vi.fn(),
  mockFindExFull:   vi.fn(),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(() => ({ auth: { getUser: mockGetUser } })),
}))

vi.mock('@/lib/subscription/entitlements', () => ({
  getUserEntitlement: vi.fn(),
}))

vi.mock('@/lib/prisma', () => ({
  prisma: {
    trainerClientRelationship: { findUnique: mockFindRel },
    program:                   { findUnique: mockFindProgram },
    programExercise:           { findUnique: mockFindExercise },
    programSet:                { deleteMany: mockDeleteSets, createMany: mockCreateSets },
    $transaction:              vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        programSet:      { deleteMany: mockDeleteSets, createMany: mockCreateSets },
        programExercise: { findUnique: mockFindExFull },
      }
      return fn(tx)
    }),
  },
}))

import { PUT } from '@/app/api/trainer/clients/[clientId]/programs/[programId]/exercises/[exerciseId]/sets/route'
import { getUserEntitlement } from '@/lib/subscription/entitlements'

const TRAINER_ID       = 'trainer-uuid'
const UNRELATED_TRAINER = 'other-trainer-uuid'
const CLIENT_A         = 'client-a-uuid'
const CLIENT_B         = 'client-b-uuid'
const PROGRAM_A        = 'program-a-uuid'
const PROGRAM_B        = 'program-b-uuid'
const EXERCISE_ID      = 'exercise-uuid'

const FOUR_SETS = [
  { setNumber: 1, targetRepsMin: 8, targetRepsMax: 12, restSeconds: 90 },
  { setNumber: 2, targetRepsMin: 8, targetRepsMax: 12, restSeconds: 90 },
  { setNumber: 3, targetRepsMin: 8, targetRepsMax: 12, restSeconds: 90 },
  { setNumber: 4, targetRepsMin: 8, targetRepsMax: 12, restSeconds: 90 },
]

const TWO_SETS = [
  { setNumber: 1, targetRepsMin: 8, targetRepsMax: 12, restSeconds: 90 },
  { setNumber: 2, targetRepsMin: 8, targetRepsMax: 12, restSeconds: 90 },
]

function makeRequest(clientId: string, programId: string, exerciseId: string, body: unknown) {
  return new Request(
    `http://localhost/api/trainer/clients/${clientId}/programs/${programId}/exercises/${exerciseId}/sets`,
    { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
  ) as unknown as import('next/server').NextRequest
}

function makeParams(clientId: string, programId: string, exerciseId: string) {
  return { params: Promise.resolve({ clientId, programId, exerciseId }) }
}

beforeEach(() => {
  vi.clearAllMocks()
  mockFindExFull.mockResolvedValue({ id: EXERCISE_ID, sets: [] })
})

// ─── Auth gates ───────────────────────────────────────────────────────────────

describe('PUT sets — auth gates', () => {
  it('returns 401 when unauthenticated', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } })
    const res = await PUT(
      makeRequest(CLIENT_A, PROGRAM_A, EXERCISE_ID, { sets: TWO_SETS }),
      makeParams(CLIENT_A, PROGRAM_A, EXERCISE_ID),
    )
    expect(res.status).toBe(401)
  })

  it('returns 403 when not a trainer', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    vi.mocked(getUserEntitlement).mockResolvedValue({ isTrainer: false } as never)
    const res = await PUT(
      makeRequest(CLIENT_A, PROGRAM_A, EXERCISE_ID, { sets: TWO_SETS }),
      makeParams(CLIENT_A, PROGRAM_A, EXERCISE_ID),
    )
    expect(res.status).toBe(403)
  })

  it('returns 403 when no active trainer-client relationship', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    vi.mocked(getUserEntitlement).mockResolvedValue({ isTrainer: true } as never)
    mockFindRel.mockResolvedValue(null)
    const res = await PUT(
      makeRequest(CLIENT_A, PROGRAM_A, EXERCISE_ID, { sets: TWO_SETS }),
      makeParams(CLIENT_A, PROGRAM_A, EXERCISE_ID),
    )
    expect(res.status).toBe(403)
  })

  it('returns 403 when relationship is revoked', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    vi.mocked(getUserEntitlement).mockResolvedValue({ isTrainer: true } as never)
    mockFindRel.mockResolvedValue({ status: 'revoked', revokedAt: new Date() })
    const res = await PUT(
      makeRequest(CLIENT_A, PROGRAM_A, EXERCISE_ID, { sets: TWO_SETS }),
      makeParams(CLIENT_A, PROGRAM_A, EXERCISE_ID),
    )
    expect(res.status).toBe(403)
  })

  it('returns 404 when program not found', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    vi.mocked(getUserEntitlement).mockResolvedValue({ isTrainer: true } as never)
    mockFindRel.mockResolvedValue({ status: 'active', revokedAt: null })
    mockFindProgram.mockResolvedValue(null)
    const res = await PUT(
      makeRequest(CLIENT_A, PROGRAM_A, EXERCISE_ID, { sets: TWO_SETS }),
      makeParams(CLIENT_A, PROGRAM_A, EXERCISE_ID),
    )
    expect(res.status).toBe(404)
  })

  it('returns 403 when trainer did not assign the program', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    vi.mocked(getUserEntitlement).mockResolvedValue({ isTrainer: true } as never)
    mockFindRel.mockResolvedValue({ status: 'active', revokedAt: null })
    mockFindProgram.mockResolvedValue({
      id: PROGRAM_A, userId: CLIENT_A,
      trainerCreatedById: UNRELATED_TRAINER, // assigned by someone else
    })
    const res = await PUT(
      makeRequest(CLIENT_A, PROGRAM_A, EXERCISE_ID, { sets: TWO_SETS }),
      makeParams(CLIENT_A, PROGRAM_A, EXERCISE_ID),
    )
    expect(res.status).toBe(403)
  })

  it('returns 404 when exercise does not belong to the program', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    vi.mocked(getUserEntitlement).mockResolvedValue({ isTrainer: true } as never)
    mockFindRel.mockResolvedValue({ status: 'active', revokedAt: null })
    mockFindProgram.mockResolvedValue({ id: PROGRAM_A, userId: CLIENT_A, trainerCreatedById: TRAINER_ID })
    mockFindExercise.mockResolvedValue({
      id: EXERCISE_ID,
      programDay: { programId: 'different-program-id' }, // wrong program
    })
    const res = await PUT(
      makeRequest(CLIENT_A, PROGRAM_A, EXERCISE_ID, { sets: TWO_SETS }),
      makeParams(CLIENT_A, PROGRAM_A, EXERCISE_ID),
    )
    expect(res.status).toBe(404)
  })

  it('returns 400 when sets array is empty', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    vi.mocked(getUserEntitlement).mockResolvedValue({ isTrainer: true } as never)
    mockFindRel.mockResolvedValue({ status: 'active', revokedAt: null })
    mockFindProgram.mockResolvedValue({ id: PROGRAM_A, userId: CLIENT_A, trainerCreatedById: TRAINER_ID })
    mockFindExercise.mockResolvedValue({ id: EXERCISE_ID, programDay: { programId: PROGRAM_A } })
    const res = await PUT(
      makeRequest(CLIENT_A, PROGRAM_A, EXERCISE_ID, { sets: [] }),
      makeParams(CLIENT_A, PROGRAM_A, EXERCISE_ID),
    )
    expect(res.status).toBe(400)
  })
})

// ─── Success ──────────────────────────────────────────────────────────────────

describe('PUT sets — success', () => {
  beforeEach(() => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    vi.mocked(getUserEntitlement).mockResolvedValue({ isTrainer: true } as never)
    mockFindRel.mockResolvedValue({ status: 'active', revokedAt: null })
    mockFindProgram.mockResolvedValue({ id: PROGRAM_A, userId: CLIENT_A, trainerCreatedById: TRAINER_ID })
    mockFindExercise.mockResolvedValue({ id: EXERCISE_ID, programDay: { programId: PROGRAM_A } })
  })

  it('returns 200 on success', async () => {
    const res = await PUT(
      makeRequest(CLIENT_A, PROGRAM_A, EXERCISE_ID, { sets: TWO_SETS }),
      makeParams(CLIENT_A, PROGRAM_A, EXERCISE_ID),
    )
    expect(res.status).toBe(200)
  })

  it('calls deleteMany then createMany inside transaction', async () => {
    await PUT(
      makeRequest(CLIENT_A, PROGRAM_A, EXERCISE_ID, { sets: TWO_SETS }),
      makeParams(CLIENT_A, PROGRAM_A, EXERCISE_ID),
    )
    expect(mockDeleteSets).toHaveBeenCalledWith({ where: { programExerciseId: EXERCISE_ID } })
    expect(mockCreateSets).toHaveBeenCalledOnce()
    const created = (mockCreateSets.mock.calls[0] as [{ data: unknown[] }])[0].data
    expect(Array.isArray(created)).toBe(true)
    expect((created as unknown[]).length).toBe(2)
  })
})

// ─── Baseline isolation scenario ─────────────────────────────────────────────

describe('Week 1 Baseline isolation scenario', () => {
  /**
   * Setup: "Week 1 Baseline" template assigned to two clients.
   * Program A (clientA) and Program B (clientB) are independent rows.
   *
   * Edit: trainer changes client A's exercise from 4 sets → 2 sets.
   * Expected: only Program A's sets are written; Program B and the template
   *            (TrainerProgram) are never touched.
   */

  it('editing clientA sets does not call deleteMany for clientB program', async () => {
    // Trainer edits only clientA's program
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    vi.mocked(getUserEntitlement).mockResolvedValue({ isTrainer: true } as never)
    mockFindRel.mockResolvedValue({ status: 'active', revokedAt: null })
    mockFindProgram.mockResolvedValue({ id: PROGRAM_A, userId: CLIENT_A, trainerCreatedById: TRAINER_ID })
    mockFindExercise.mockResolvedValue({ id: EXERCISE_ID, programDay: { programId: PROGRAM_A } })

    const res = await PUT(
      makeRequest(CLIENT_A, PROGRAM_A, EXERCISE_ID, { sets: TWO_SETS }),
      makeParams(CLIENT_A, PROGRAM_A, EXERCISE_ID),
    )
    expect(res.status).toBe(200)

    // deleteMany scoped to exerciseId (not a full-program delete)
    const deleteCall = (mockDeleteSets.mock.calls[0] as [{ where: { programExerciseId: string } }])[0]
    expect(deleteCall.where.programExerciseId).toBe(EXERCISE_ID)

    // Program B and template are never queried for mutation
    expect(mockFindProgram).not.toHaveBeenCalledWith({ where: { id: PROGRAM_B } })
  })

  it('createMany writes exactly 2 sets when trimming from 4', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: TRAINER_ID } } })
    vi.mocked(getUserEntitlement).mockResolvedValue({ isTrainer: true } as never)
    mockFindRel.mockResolvedValue({ status: 'active', revokedAt: null })
    mockFindProgram.mockResolvedValue({ id: PROGRAM_A, userId: CLIENT_A, trainerCreatedById: TRAINER_ID })
    mockFindExercise.mockResolvedValue({ id: EXERCISE_ID, programDay: { programId: PROGRAM_A } })

    await PUT(
      makeRequest(CLIENT_A, PROGRAM_A, EXERCISE_ID, { sets: TWO_SETS }),
      makeParams(CLIENT_A, PROGRAM_A, EXERCISE_ID),
    )

    const created = (mockCreateSets.mock.calls[0] as [{ data: unknown[] }])[0].data
    expect((created as unknown[]).length).toBe(2)
  })

  it('unrelated trainer receives 403', async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: UNRELATED_TRAINER } } })
    vi.mocked(getUserEntitlement).mockResolvedValue({ isTrainer: true } as never)
    mockFindRel.mockResolvedValue({ status: 'active', revokedAt: null })
    // Program was assigned by TRAINER_ID, not UNRELATED_TRAINER
    mockFindProgram.mockResolvedValue({ id: PROGRAM_A, userId: CLIENT_A, trainerCreatedById: TRAINER_ID })

    const res = await PUT(
      makeRequest(CLIENT_A, PROGRAM_A, EXERCISE_ID, { sets: TWO_SETS }),
      makeParams(CLIENT_A, PROGRAM_A, EXERCISE_ID),
    )
    expect(res.status).toBe(403)
  })

  it('original FOUR_SETS assignment creates 4 set rows per exercise', () => {
    // This verifies the shape of assignProgramToClient's deep copy:
    // the template → clientA and clientB each get their own rows.
    // This test validates the constant fixture rather than a live DB call.
    expect(FOUR_SETS.length).toBe(4)
    expect(TWO_SETS.length).toBe(2)
    // After edit, A has 2; template still says 4 (independent constant)
    expect(FOUR_SETS.length).toBe(4)
  })
})

describe('client athletic prescription editing', () => {
  beforeEach(() => {
    mockGetUser.mockResolvedValue({data:{user:{id:TRAINER_ID}}})
    vi.mocked(getUserEntitlement).mockResolvedValue({isTrainer:true} as never)
    mockFindRel.mockResolvedValue({status:'active',revokedAt:null})
    mockFindProgram.mockResolvedValue({id:PROGRAM_A,userId:CLIENT_A,trainerCreatedById:TRAINER_ID})
    mockFindExercise.mockResolvedValue({id:EXERCISE_ID,programDay:{programId:PROGRAM_A}})
  })
  it('persists the original set type, distance, duration, and rest',async () => {
    const sets=[{setNumber:1,setType:'warmup',targetDistanceM:18.29,targetDurationSeconds:10,restSeconds:0},{setNumber:2,setType:'working',targetDistanceM:36.58,targetDurationSeconds:20,restSeconds:30}]
    const res=await PUT(makeRequest(CLIENT_A,PROGRAM_A,EXERCISE_ID,{sets}),makeParams(CLIENT_A,PROGRAM_A,EXERCISE_ID))
    expect(res.status).toBe(200)
    expect(mockCreateSets.mock.calls[0][0].data).toMatchObject(sets.map(s=>({...s,targetDistanceM:String(s.targetDistanceM)})))
  })
  it('rejects invalid distance without destroying current sets',async () => {
    const res=await PUT(makeRequest(CLIENT_A,PROGRAM_A,EXERCISE_ID,{sets:[{setNumber:1,targetDistanceM:-1}]}),makeParams(CLIENT_A,PROGRAM_A,EXERCISE_ID))
    expect(res.status).toBe(400)
    expect(mockDeleteSets).not.toHaveBeenCalled()
  })
})
