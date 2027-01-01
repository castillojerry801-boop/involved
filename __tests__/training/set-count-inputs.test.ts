import { describe, expect, it } from 'vitest'
import { commitDraftCount } from '@/lib/training/numeric-input-draft'

describe('commitDraftCount', () => {
  it('reverts to current when draft is empty string', () => {
    expect(commitDraftCount('', 3, 1, 20)).toBe(3)
  })

  it('reverts to current when draft is null', () => {
    expect(commitDraftCount(null, 3, 1, 20)).toBe(3)
  })

  it('reverts to current when draft is whitespace', () => {
    expect(commitDraftCount('   ', 1, 1, 20)).toBe(1)
  })

  it('commits 4 when draft is "4" (replacing 1 with 4)', () => {
    expect(commitDraftCount('4', 1, 1, 20)).toBe(4)
  })

  it('commits multi-digit count 12', () => {
    expect(commitDraftCount('12', 3, 1, 20)).toBe(12)
  })

  it('reverts when draft equals max + 1', () => {
    expect(commitDraftCount('21', 3, 1, 20)).toBe(3)
  })

  it('reverts when draft is below min', () => {
    expect(commitDraftCount('0', 3, 1, 20)).toBe(3)
  })

  it('commits max value exactly', () => {
    expect(commitDraftCount('20', 3, 1, 20)).toBe(20)
  })

  it('commits min value exactly', () => {
    expect(commitDraftCount('1', 5, 1, 20)).toBe(1)
  })

  it('reverts when draft is non-numeric', () => {
    expect(commitDraftCount('abc', 3, 1, 20)).toBe(3)
  })

  it('handles round counts with min=1 max=50', () => {
    expect(commitDraftCount('3', 1, 1, 50)).toBe(3)
    expect(commitDraftCount('51', 3, 1, 50)).toBe(3)
    expect(commitDraftCount('', 3, 1, 50)).toBe(3)
  })
})

describe('set array preservation on count change', () => {
  interface SetDraft {
    setNumber: number
    targetWeightKg: number | null
    targetRepsMin: number | null
    targetRepsMax: number | null
  }

  function resizeSets(sets: SetDraft[], newCount: number): SetDraft[] {
    if (newCount === sets.length) return sets
    if (newCount < sets.length) return sets.slice(0, newCount).map((s, i) => ({ ...s, setNumber: i + 1 }))
    const last = sets[sets.length - 1] ?? { setNumber: 1, targetWeightKg: null, targetRepsMin: 8, targetRepsMax: 12 }
    return [
      ...sets,
      ...Array.from({ length: newCount - sets.length }, (_, i) => ({
        ...last,
        setNumber: sets.length + i + 1,
      })),
    ]
  }

  it('preserves existing set prescriptions when increasing count', () => {
    const original: SetDraft[] = [
      { setNumber: 1, targetWeightKg: 50, targetRepsMin: 8, targetRepsMax: 12 },
      { setNumber: 2, targetWeightKg: 55, targetRepsMin: 8, targetRepsMax: 12 },
      { setNumber: 3, targetWeightKg: 60, targetRepsMin: 8, targetRepsMax: 12 },
    ]
    const resized = resizeSets(original, 5)
    expect(resized[0].targetWeightKg).toBe(50)
    expect(resized[1].targetWeightKg).toBe(55)
    expect(resized[2].targetWeightKg).toBe(60)
    expect(resized.length).toBe(5)
    expect(resized[4].setNumber).toBe(5)
  })

  it('truncates from the end when decreasing count', () => {
    const original: SetDraft[] = [
      { setNumber: 1, targetWeightKg: 50, targetRepsMin: 8, targetRepsMax: 12 },
      { setNumber: 2, targetWeightKg: 55, targetRepsMin: 8, targetRepsMax: 12 },
      { setNumber: 3, targetWeightKg: 60, targetRepsMin: 8, targetRepsMax: 12 },
    ]
    const resized = resizeSets(original, 2)
    expect(resized.length).toBe(2)
    expect(resized[0].targetWeightKg).toBe(50)
    expect(resized[1].targetWeightKg).toBe(55)
  })

  it('does not resize when draft is empty (no commit)', () => {
    const original: SetDraft[] = [
      { setNumber: 1, targetWeightKg: 50, targetRepsMin: 8, targetRepsMax: 12 },
    ]
    // When draft is '', commitDraftCount returns 1 (current) — no resize needed
    const committed = commitDraftCount('', 1, 1, 20)
    expect(committed).toBe(1)
    // Only resize when committed !== current
    const resized = committed === original.length ? original : resizeSets(original, committed)
    expect(resized.length).toBe(1)
  })
})
