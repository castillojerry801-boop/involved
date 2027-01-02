/**
 * Workout fingerprinting — identity and content hashes.
 *
 * Uses two independent FNV-1a 32-bit seeds to produce a 64-bit (16 hex char)
 * fingerprint. This is deterministic, collision-resistant enough for workout
 * dedup (P(any collision) ≈ 0 for typical import sizes), and works in both
 * browser and Node environments without any external dependencies.
 */

/** Two-seed FNV-1a — produces a 16-char hex string (64 bits). */
function fnv64(input: string): string {
  let h1 = 0x811c9dc5 >>> 0
  let h2 = 0x9747b28c >>> 0
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0
    h2 = Math.imul(h2 ^ c, 0x01000193) >>> 0
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')
}

/**
 * Structural identity fingerprint.
 * Changes when the workout's date, name, exercise list, or set count changes.
 * Same sourceId = structurally the same session (may still have changed data).
 */
export function workoutSourceId(params: {
  date: string
  name: string
  exerciseNames: string[]
  setCount: number
}): string {
  const key = `${params.date}|${params.name}|${params.exerciseNames.slice().sort().join(',')}|${params.setCount}`
  return fnv64(key)
}

/**
 * Data content fingerprint.
 * Changes when weights or reps change even if structure is unchanged.
 * Same sourceId + different contentHash = conflict requiring user review.
 */
export function workoutContentHash(params: {
  date: string
  name: string
  exerciseNames: string[]
  setCount: number
  weights: (number | null)[]
  reps: (number | null)[]
}): string {
  const sortedWeights = params.weights.map(w => w ?? 'null').join(',')
  const sortedReps    = params.reps.map(r => r ?? 'null').join(',')
  const key = `${params.date}|${params.name}|${params.exerciseNames.slice().sort().join(',')}|${params.setCount}|${sortedWeights}|${sortedReps}`
  return fnv64(key)
}
