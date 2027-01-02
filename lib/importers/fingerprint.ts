/**
 * Workout fingerprinting — identity and content hashes.
 *
 * Uses two independent FNV-1a 32-bit seeds to produce a 64-bit (16 hex char)
 * fingerprint. Deterministic, works in browser and Node without external deps.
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
 *
 * Uses the raw source timestamp string (exactly as it appears in the CSV) so
 * that two sessions on the same day (e.g. 08:00 and 12:00) produce distinct
 * source IDs even when the parsed UTC Date would be the same after timezone
 * normalisation.
 *
 * Same sourceId = structurally the same session (may still have changed data).
 */
export function workoutSourceId(params: {
  source: string              // 'hevy' | 'strong' | 'fitnotes'
  rawSourceTimestamp: string  // exact CSV timestamp string, not parsed
  name: string
}): string {
  const key = `${params.source}|${params.rawSourceTimestamp}|${params.name}`
  return fnv64(key)
}

interface SetForHash {
  order: number
  weightKg:     number | null
  reps:         number | null
  durationSecs: number | null
  distanceM:    number | null
  setType:      string
  rpe:          number | null
}

interface ExerciseForHash {
  sourceName: string
  sets: SetForHash[]
}

/**
 * Data content fingerprint.
 *
 * Covers all meaningful performance fields (weight, reps, distance, duration,
 * set type, RPE). Notes are intentionally excluded so that editorial corrections
 * to notes do not create spurious conflicts.
 *
 * Same sourceId + different contentHash = data changed, requires user review.
 */
export function workoutContentHash(params: {
  rawSourceTimestamp: string
  name: string
  exercises: ExerciseForHash[]
}): string {
  const canonical = {
    timestamp: params.rawSourceTimestamp,
    name: params.name,
    exercises: [...params.exercises]
      .sort((a, b) => a.sourceName.localeCompare(b.sourceName))
      .map(ex => ({
        name: ex.sourceName,
        sets: [...ex.sets]
          .sort((a, b) => a.order - b.order)
          .map(s => ({
            order:    s.order,
            w:        s.weightKg   != null ? Math.round(s.weightKg   * 100) / 100 : null,
            r:        s.reps,
            dur:      s.durationSecs,
            dist:     s.distanceM  != null ? Math.round(s.distanceM  * 100) / 100 : null,
            type:     s.setType,
            rpe:      s.rpe,
          })),
      })),
  }
  return fnv64(JSON.stringify(canonical))
}
