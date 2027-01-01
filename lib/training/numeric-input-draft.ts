/**
 * Commit a draft string value for a numeric count input.
 * Returns `current` unchanged when the draft is empty, invalid, fractional,
 * contains non-numeric characters, or is outside [min, max].
 * Never clamps — always reverts to `current` on invalid input.
 */
export function commitDraftCount(
  draft: string | null | undefined,
  current: number,
  min: number,
  max: number,
): number {
  const trimmed = (draft ?? '').trim()
  if (!trimmed) return current
  // Reject anything that is not a pure integer string (rejects "3.5", "3abc", "3,5")
  if (!/^\d+$/.test(trimmed)) return current
  const n = Number(trimmed)
  if (!Number.isFinite(n) || !Number.isInteger(n)) return current
  if (n < min || n > max) return current
  return n
}

/**
 * Resize a set array to `newCount` entries while preserving existing individual
 * set prescriptions. Appends copies of the last set for additions (with updated
 * setNumber); truncates from the end for reductions.
 *
 * `makeDefault` is called only when the sets array is empty and a new entry
 * is needed. When sets is non-empty, the last set is used as the template.
 */
export function resizeSets<T extends { setNumber: number }>(
  sets: T[],
  newCount: number,
  makeDefault: () => Omit<T, 'setNumber'>,
): T[] {
  if (newCount === sets.length) return sets
  if (newCount < sets.length) {
    return sets.slice(0, newCount).map((s, i) => ({ ...s, setNumber: i + 1 }))
  }
  const last = sets[sets.length - 1] ?? ({ ...makeDefault(), setNumber: 0 } as T)
  return [
    ...sets,
    ...Array.from({ length: newCount - sets.length }, (_, i) => ({
      ...last,
      setNumber: sets.length + i + 1,
    }) as T),
  ]
}
