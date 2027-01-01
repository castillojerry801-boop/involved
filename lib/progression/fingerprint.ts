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

// Produces a short deterministic hex hash of the prescribed set state.
// Used by the apply endpoint to detect stale recommendations: if the
// prescription changed between recommendation fetch and apply click,
// the fingerprints will diverge and the apply is rejected (409).
export function fingerprintSets(sets: FingerprintableSet[]): string {
  const sorted = [...sets].sort((a, b) => a.setNumber - b.setNumber)
  const payload = sorted.map(s => ({
    id: s.id,
    setType: s.setType,
    targetWeightKg: s.targetWeightKg != null ? Number(s.targetWeightKg) : null,
    targetReps: s.targetReps,
    targetRepsMin: s.targetRepsMin,
    targetRepsMax: s.targetRepsMax,
    completed: s.completed,
  }))
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 16)
}
