import { describe, expect, it } from 'vitest'
import { commitDraftCount, resizeSets } from '@/lib/training/numeric-input-draft'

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

  it('reverts when draft is fractional ("3.5")', () => {
    expect(commitDraftCount('3.5', 3, 1, 20)).toBe(3)
  })

  it('reverts when draft has non-numeric suffix ("3abc")', () => {
    expect(commitDraftCount('3abc', 3, 1, 20)).toBe(3)
  })

  it('reverts when draft has embedded space ("3 5")', () => {
    expect(commitDraftCount('3 5', 3, 1, 20)).toBe(3)
  })

  it('reverts when draft has comma separator ("3,5")', () => {
    expect(commitDraftCount('3,5', 3, 1, 20)).toBe(3)
  })
})

describe('set array preservation on count change', () => {
  interface SetDraft {
    setNumber: number
    targetWeightKg: number | null
    targetRepsMin: number | null
    targetRepsMax: number | null
  }

  function makeDefault(): Omit<SetDraft, 'setNumber'> {
    return { targetWeightKg: null, targetRepsMin: 8, targetRepsMax: 12 }
  }

  it('preserves existing set prescriptions when increasing count', () => {
    const original: SetDraft[] = [
      { setNumber: 1, targetWeightKg: 50, targetRepsMin: 8, targetRepsMax: 12 },
      { setNumber: 2, targetWeightKg: 55, targetRepsMin: 8, targetRepsMax: 12 },
      { setNumber: 3, targetWeightKg: 60, targetRepsMin: 8, targetRepsMax: 12 },
    ]
    const resized = resizeSets(original, 5, makeDefault)
    expect(resized[0].targetWeightKg).toBe(50)
    expect(resized[1].targetWeightKg).toBe(55)
    expect(resized[2].targetWeightKg).toBe(60)
    expect(resized.length).toBe(5)
    expect(resized[4].setNumber).toBe(5)
  })

  it('appended sets copy the last set prescription', () => {
    const original: SetDraft[] = [
      { setNumber: 1, targetWeightKg: 50, targetRepsMin: 5, targetRepsMax: 5 },
      { setNumber: 2, targetWeightKg: 60, targetRepsMin: 5, targetRepsMax: 5 },
    ]
    const resized = resizeSets(original, 4, makeDefault)
    expect(resized[2].targetWeightKg).toBe(60)  // copy of last
    expect(resized[3].targetWeightKg).toBe(60)
    expect(resized[2].setNumber).toBe(3)
    expect(resized[3].setNumber).toBe(4)
  })

  it('truncates from the end when decreasing count', () => {
    const original: SetDraft[] = [
      { setNumber: 1, targetWeightKg: 50, targetRepsMin: 8, targetRepsMax: 12 },
      { setNumber: 2, targetWeightKg: 55, targetRepsMin: 8, targetRepsMax: 12 },
      { setNumber: 3, targetWeightKg: 60, targetRepsMin: 8, targetRepsMax: 12 },
    ]
    const resized = resizeSets(original, 2, makeDefault)
    expect(resized.length).toBe(2)
    expect(resized[0].targetWeightKg).toBe(50)
    expect(resized[1].targetWeightKg).toBe(55)
  })

  it('does not resize when draft is empty (no commit)', () => {
    const original: SetDraft[] = [
      { setNumber: 1, targetWeightKg: 50, targetRepsMin: 8, targetRepsMax: 12 },
    ]
    const committed = commitDraftCount('', 1, 1, 20)
    expect(committed).toBe(1)
    // Only resize when committed !== current
    const resized = committed === original.length ? original : resizeSets(original, committed, makeDefault)
    expect(resized.length).toBe(1)
  })

  it('save handler resolves pending draft without blur', () => {
    // Simulates: user typed "5" in set count but clicks Save without blurring
    const currentSets: SetDraft[] = [
      { setNumber: 1, targetWeightKg: 80, targetRepsMin: 5, targetRepsMax: 5 },
      { setNumber: 2, targetWeightKg: 80, targetRepsMin: 5, targetRepsMax: 5 },
      { setNumber: 3, targetWeightKg: 80, targetRepsMin: 5, targetRepsMax: 5 },
    ]
    const pendingDraft = '5'
    const committed = commitDraftCount(pendingDraft, currentSets.length, 1, 20)
    const effective = committed !== currentSets.length
      ? resizeSets(currentSets, committed, () => ({ targetWeightKg: 80, targetRepsMin: 5, targetRepsMax: 5 }))
      : currentSets
    expect(effective.length).toBe(5)
    expect(effective[0].targetWeightKg).toBe(80)
    expect(effective[2].targetWeightKg).toBe(80)
    expect(effective[3].setNumber).toBe(4)
    expect(effective[4].setNumber).toBe(5)
  })

  it('save handler reverts malformed draft and preserves current sets', () => {
    // Simulates: user typed "3.5" then clicks Save — should revert to current 3
    const currentSets: SetDraft[] = [
      { setNumber: 1, targetWeightKg: 70, targetRepsMin: 8, targetRepsMax: 12 },
      { setNumber: 2, targetWeightKg: 75, targetRepsMin: 8, targetRepsMax: 12 },
      { setNumber: 3, targetWeightKg: 80, targetRepsMin: 8, targetRepsMax: 12 },
    ]
    for (const malformed of ['3.5', '3abc', '0', '21', '']) {
      const committed = commitDraftCount(malformed, currentSets.length, 1, 20)
      const effective = committed !== currentSets.length
        ? resizeSets(currentSets, committed, makeDefault)
        : currentSets
      expect(effective).toBe(currentSets)  // same reference — no resize
    }
  })
})

describe('round count validation (MAX_ROUNDS = 50)', () => {
  it('accepts 50 (MAX_ROUNDS) as a valid round count', () => {
    expect(commitDraftCount('50', 3, 1, 50)).toBe(50)
  })

  it('rejects 51 (above MAX_ROUNDS)', () => {
    expect(commitDraftCount('51', 3, 1, 50)).toBe(3)
  })

  it('rejects fractional round count "2.5"', () => {
    expect(commitDraftCount('2.5', 3, 1, 50)).toBe(3)
  })

  it('rejects "3abc" in round count field', () => {
    expect(commitDraftCount('3abc', 3, 1, 50)).toBe(3)
  })

  it('reverts empty draft for mixed rounds', () => {
    expect(commitDraftCount('', 1, 1, 50)).toBe(1)
  })
})

describe('rep range cross-field enforcement via commitDraftCount bounds', () => {
  it('rejects repsMin that exceeds repsMax (uses repsMax as upper bound)', () => {
    // repsMax is 10; user tries to set repsMin to 12 → revert to current repsMin=8
    expect(commitDraftCount('12', 8, 1, 10)).toBe(8)
  })

  it('accepts repsMin equal to repsMax', () => {
    expect(commitDraftCount('10', 8, 1, 10)).toBe(10)
  })

  it('rejects repsMax below repsMin (uses repsMin as lower bound)', () => {
    // repsMin is 8; user tries to set repsMax to 5 → revert to current repsMax=12
    expect(commitDraftCount('5', 12, 8, 999)).toBe(12)
  })

  it('accepts repsMax equal to repsMin', () => {
    expect(commitDraftCount('8', 12, 8, 999)).toBe(8)
  })
})
