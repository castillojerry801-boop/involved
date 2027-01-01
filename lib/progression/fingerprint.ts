import { createHash } from 'crypto'

interface FingerprintableSet {
  id: string
  setNumber: number
  setType: string
  targetWeightKg: unknown
  targetReps: number | null
  targetRepsMin: number | null
  targetRepsMax: number | null
  completed: boolean
}

// Produces a short deterministic hex hash of the prescribed set state and
// exercise identity. The exerciseId is included so that an exercise swap
// invalidates the fingerprint even if the set data is otherwise unchanged.
// Used by the apply endpoint to detect stale recommendations (409 on mismatch).
export function fingerprintSets(sets: FingerprintableSet[], exerciseId: string): string {
  const sorted = [...sets].sort((a, b) => a.setNumber - b.setNumber)
  const payload = {
    exerciseId,
    sets: sorted.map(s => ({
      id: s.id,
      setType: s.setType,
      targetWeightKg: s.targetWeightKg != null ? Number(s.targetWeightKg) : null,
      targetReps: s.targetReps,
      targetRepsMin: s.targetRepsMin,
      targetRepsMax: s.targetRepsMax,
      completed: s.completed,
    })),
  }
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 16)
}
