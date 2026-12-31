import { describe, test, expect } from 'vitest'
import {
  calcWeightGoalTimeline,
  calcMilestones,
  calcWeeklyProjection,
  RATE_OPTIONS_KG,
  LOSS_RATE_OPTIONS_KG,
  GAIN_RATE_OPTIONS_KG,
  type WeightGoalDirection,
} from '@/lib/calculators/weight-goal'

// Fixed reference date for deterministic projection tests
const TODAY = new Date('2026-01-01T00:00:00Z')

// ─── Direction detection ──────────────────────────────────────────────────────

describe('calcWeightGoalTimeline — direction', () => {
  test('current > goal → loss', () => {
    const r = calcWeightGoalTimeline(80, 70, 0.5, TODAY)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.direction).toBe<WeightGoalDirection>('loss')
  })

  test('current < goal → gain', () => {
    const r = calcWeightGoalTimeline(60, 75, 0.5, TODAY)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.direction).toBe<WeightGoalDirection>('gain')
  })

  test('current === goal → maintain', () => {
    const r = calcWeightGoalTimeline(70, 70, 0.5, TODAY)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.direction).toBe<WeightGoalDirection>('maintain')
      expect(r.weeks).toBe(0)
    }
  })

  test('difference < 0.05 kg treated as maintain', () => {
    const r = calcWeightGoalTimeline(70, 70.03, 0.5, TODAY)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.direction).toBe('maintain')
  })
})

// ─── Week calculation ─────────────────────────────────────────────────────────

describe('calcWeightGoalTimeline — weeks', () => {
  test('10 kg diff at 0.5 kg/week → 20 weeks', () => {
    const r = calcWeightGoalTimeline(80, 70, 0.5, TODAY)
    if (r.ok) expect(r.weeks).toBe(20)
  })

  test('ceiling applied: 10.1 kg diff at 0.5 kg/week → 21 weeks', () => {
    const r = calcWeightGoalTimeline(80.1, 70, 0.5, TODAY)
    if (r.ok) expect(r.weeks).toBe(21)
  })

  test('5 kg diff at 1.0 kg/week → 5 weeks', () => {
    const r = calcWeightGoalTimeline(65, 70, 1.0, TODAY)
    if (r.ok) expect(r.weeks).toBe(5)
  })

  test('very gradual: 1 kg diff at 0.125 kg/week → 8 weeks', () => {
    const r = calcWeightGoalTimeline(80, 79, 0.125, TODAY)
    if (r.ok) expect(r.weeks).toBe(8)
  })

  test('weightDiffKg is the absolute difference', () => {
    const r = calcWeightGoalTimeline(80, 70, 0.5, TODAY)
    if (r.ok) expect(r.weightDiffKg).toBeCloseTo(10, 5)
  })

  test('weightDiffKg is absolute for gain direction too', () => {
    const r = calcWeightGoalTimeline(60, 70, 0.5, TODAY)
    if (r.ok) expect(r.weightDiffKg).toBeCloseTo(10, 5)
  })
})

// ─── Projected date ───────────────────────────────────────────────────────────

describe('calcWeightGoalTimeline — projected date', () => {
  test('20 weeks adds exactly 140 days', () => {
    const r = calcWeightGoalTimeline(80, 70, 0.5, TODAY)
    if (r.ok) {
      // Use getTime() comparison — timezone-agnostic since both sides have the same offset
      const MS_PER_DAY = 24 * 60 * 60 * 1000
      const daysDiff = Math.round((r.projectedDate.getTime() - TODAY.getTime()) / MS_PER_DAY)
      expect(daysDiff).toBe(140)
    }
  })

  test('maintain → projected date equals today', () => {
    const r = calcWeightGoalTimeline(70, 70, 0.5, TODAY)
    if (r.ok) {
      expect(r.projectedDate.getTime()).toBe(TODAY.getTime())
    }
  })
})

// ─── RATE_OPTIONS_KG ─────────────────────────────────────────────────────────

describe('RATE_OPTIONS_KG', () => {
  test('contains 5 options', () => {
    expect(RATE_OPTIONS_KG.length).toBe(5)
  })

  test('all values are positive and finite', () => {
    RATE_OPTIONS_KG.forEach(r => {
      expect(r).toBeGreaterThan(0)
      expect(isFinite(r)).toBe(true)
    })
  })

  test('options are in ascending order', () => {
    for (let i = 1; i < RATE_OPTIONS_KG.length; i++) {
      expect(RATE_OPTIONS_KG[i]).toBeGreaterThan(RATE_OPTIONS_KG[i - 1])
    }
  })

  test('slowest option is 0.125 kg/week', () => {
    expect(RATE_OPTIONS_KG[0]).toBe(0.125)
  })

  test('fastest option is 1.0 kg/week', () => {
    expect(RATE_OPTIONS_KG[RATE_OPTIONS_KG.length - 1]).toBe(1.0)
  })
})

// ─── Input validation ─────────────────────────────────────────────────────────

describe('calcWeightGoalTimeline — invalid inputs', () => {
  test('zero current weight → error', () => {
    const r = calcWeightGoalTimeline(0, 70, 0.5, TODAY)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('invalid_current_weight')
  })

  test('negative current weight → error', () => {
    const r = calcWeightGoalTimeline(-5, 70, 0.5, TODAY)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('invalid_current_weight')
  })

  test('current weight > 500 kg → error', () => {
    const r = calcWeightGoalTimeline(501, 400, 0.5, TODAY)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('invalid_current_weight')
  })

  test('zero goal weight → error', () => {
    const r = calcWeightGoalTimeline(70, 0, 0.5, TODAY)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('invalid_goal_weight')
  })

  test('NaN current weight → error', () => {
    const r = calcWeightGoalTimeline(NaN, 70, 0.5, TODAY)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('invalid_current_weight')
  })

  test('NaN goal weight → error', () => {
    const r = calcWeightGoalTimeline(70, NaN, 0.5, TODAY)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('invalid_goal_weight')
  })

  test('zero rate → error', () => {
    const r = calcWeightGoalTimeline(80, 70, 0, TODAY)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('invalid_rate')
  })

  test('negative rate → error', () => {
    const r = calcWeightGoalTimeline(80, 70, -0.5, TODAY)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('invalid_rate')
  })

  test('Infinity rate → error', () => {
    const r = calcWeightGoalTimeline(80, 70, Infinity, TODAY)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('invalid_rate')
  })
})

// ─── Unit-invariant symmetry ──────────────────────────────────────────────────

describe('calcWeightGoalTimeline — symmetry', () => {
  test('loss 80→70 and gain 70→80 at same rate produce the same week count', () => {
    const loss = calcWeightGoalTimeline(80, 70, 0.5, TODAY)
    const gain = calcWeightGoalTimeline(70, 80, 0.5, TODAY)
    if (loss.ok && gain.ok) {
      expect(loss.weeks).toBe(gain.weeks)
      expect(loss.weightDiffKg).toBeCloseTo(gain.weightDiffKg, 5)
    }
  })
})

// ─── calcMilestones ───────────────────────────────────────────────────────────

describe('calcMilestones — loss scenario (80→70, 0.5 kg/week, 20 total weeks)', () => {
  const ms = calcMilestones(80, 70, 0.5, TODAY)

  test('returns 4 milestones', () => expect(ms.length).toBe(4))

  test('percents are 25, 50, 75, 100', () => {
    expect(ms.map(m => m.percent)).toEqual([25, 50, 75, 100])
  })

  test('25% weight = 80 − 0.25×10 = 77.5 kg', () => {
    expect(ms[0].weightKg).toBeCloseTo(77.5, 2)
  })

  test('50% weight = 75 kg', () => {
    expect(ms[1].weightKg).toBeCloseTo(75, 2)
  })

  test('75% weight = 72.5 kg', () => {
    expect(ms[2].weightKg).toBeCloseTo(72.5, 2)
  })

  test('100% weight = goal (70 kg)', () => {
    expect(ms[3].weightKg).toBeCloseTo(70, 2)
  })

  test('25% estimatedWeeks = ceil(0.25×10/0.5) = 5', () => {
    expect(ms[0].estimatedWeeks).toBe(5)
  })

  test('100% estimatedWeeks = 20', () => {
    expect(ms[3].estimatedWeeks).toBe(20)
  })

  test('milestones have non-decreasing estimatedWeeks', () => {
    for (let i = 1; i < ms.length; i++) {
      expect(ms[i].estimatedWeeks).toBeGreaterThanOrEqual(ms[i - 1].estimatedWeeks)
    }
  })

  test('milestone dates advance with estimatedWeeks', () => {
    const MS_PER_DAY = 86400000
    for (let i = 0; i < ms.length; i++) {
      const dayDiff = Math.round((ms[i].estimatedDate.getTime() - TODAY.getTime()) / MS_PER_DAY)
      expect(dayDiff).toBe(ms[i].estimatedWeeks * 7)
    }
  })
})

describe('calcMilestones — gain scenario (60→70, 0.25 kg/week)', () => {
  const ms = calcMilestones(60, 70, 0.25, TODAY)

  test('returns 4 milestones', () => expect(ms.length).toBe(4))

  test('25% weight = 60 + 0.25×10 = 62.5 kg', () => {
    expect(ms[0].weightKg).toBeCloseTo(62.5, 2)
  })

  test('100% weight = 70 kg', () => {
    expect(ms[3].weightKg).toBeCloseTo(70, 2)
  })

  test('milestones increase toward goal', () => {
    for (let i = 1; i < ms.length; i++) {
      expect(ms[i].weightKg).toBeGreaterThan(ms[i - 1].weightKg)
    }
  })
})

describe('calcMilestones — edge cases', () => {
  test('maintain (diff < 0.05) → empty array', () => {
    expect(calcMilestones(70, 70.03, 0.5, TODAY)).toEqual([])
  })

  test('exact same weight → empty array', () => {
    expect(calcMilestones(70, 70, 0.5, TODAY)).toEqual([])
  })

  test('invalid current weight → empty array', () => {
    expect(calcMilestones(-5, 70, 0.5, TODAY)).toEqual([])
  })

  test('invalid goal weight → empty array', () => {
    expect(calcMilestones(80, 0, 0.5, TODAY)).toEqual([])
  })

  test('invalid rate → empty array', () => {
    expect(calcMilestones(80, 70, 0, TODAY)).toEqual([])
  })

  test('NaN current → empty array', () => {
    expect(calcMilestones(NaN, 70, 0.5, TODAY)).toEqual([])
  })
})

// ─── calcWeeklyProjection ─────────────────────────────────────────────────────

describe('calcWeeklyProjection — loss (80→70, 0.5 kg/week = 20 weeks)', () => {
  const rows = calcWeeklyProjection(80, 70, 0.5, TODAY)

  test('returns 20 rows', () => expect(rows.length).toBe(20))

  test('week numbers are 1–20', () => {
    rows.forEach((r, i) => expect(r.week).toBe(i + 1))
  })

  test('first row: week 1, weight 79.5 kg', () => {
    expect(rows[0].week).toBe(1)
    expect(rows[0].weightKg).toBeCloseTo(79.5, 2)
  })

  test('last row: week 20, weight exactly 70 kg (no overshoot)', () => {
    expect(rows[19].week).toBe(20)
    expect(rows[19].weightKg).toBeCloseTo(70, 2)
  })

  test('all rows have non-increasing weightKg', () => {
    for (let i = 1; i < rows.length; i++) {
      expect(rows[i].weightKg).toBeLessThanOrEqual(rows[i - 1].weightKg)
    }
  })

  test('no row goes below goal', () => {
    rows.forEach(r => expect(r.weightKg).toBeGreaterThanOrEqual(70 - 0.001))
  })

  test('dates advance by 7 days per row', () => {
    const MS_PER_DAY = 86400000
    for (let i = 1; i < rows.length; i++) {
      const dayDiff = Math.round((rows[i].date.getTime() - rows[i - 1].date.getTime()) / MS_PER_DAY)
      expect(dayDiff).toBe(7)
    }
  })
})

describe('calcWeeklyProjection — no overshoot with partial final week (10 kg at 3 kg/week)', () => {
  // ceil(10/3) = 4 weeks; week 4 naively = 80 - 12 = 68 (below goal 70)
  const rows = calcWeeklyProjection(80, 70, 3, TODAY)

  test('returns 4 rows', () => expect(rows.length).toBe(4))

  test('last row is exactly goal (70 kg), not 68', () => {
    expect(rows[rows.length - 1].weightKg).toBeCloseTo(70, 2)
  })

  test('no row goes below goal', () => {
    rows.forEach(r => expect(r.weightKg).toBeGreaterThanOrEqual(70 - 0.001))
  })
})

describe('calcWeeklyProjection — gain scenario (60→70, 0.5 kg/week)', () => {
  const rows = calcWeeklyProjection(60, 70, 0.5, TODAY)

  test('returns 20 rows', () => expect(rows.length).toBe(20))

  test('all rows have non-decreasing weightKg', () => {
    for (let i = 1; i < rows.length; i++) {
      expect(rows[i].weightKg).toBeGreaterThanOrEqual(rows[i - 1].weightKg)
    }
  })

  test('last row is exactly 70 kg (no overshoot above goal)', () => {
    expect(rows[rows.length - 1].weightKg).toBeCloseTo(70, 2)
  })
})

describe('calcWeeklyProjection — cap at maxRows', () => {
  // 100 kg diff at 0.125 kg/week = 800 total weeks, well above default 104
  const rows = calcWeeklyProjection(200, 100, 0.125, TODAY)

  test('returns at most 104 rows by default', () => {
    expect(rows.length).toBeLessThanOrEqual(104)
  })

  test('custom maxRows respected', () => {
    const r10 = calcWeeklyProjection(200, 100, 0.125, TODAY, 10)
    expect(r10.length).toBe(10)
  })
})

describe('calcWeeklyProjection — edge cases', () => {
  test('maintain → empty array', () => {
    expect(calcWeeklyProjection(70, 70, 0.5, TODAY)).toEqual([])
  })

  test('diff < 0.05 kg → empty array', () => {
    expect(calcWeeklyProjection(70, 70.03, 0.5, TODAY)).toEqual([])
  })

  test('invalid current weight → empty array', () => {
    expect(calcWeeklyProjection(-5, 70, 0.5, TODAY)).toEqual([])
  })

  test('invalid rate → empty array', () => {
    expect(calcWeeklyProjection(80, 70, 0, TODAY)).toEqual([])
  })

  test('NaN current → empty array', () => {
    expect(calcWeeklyProjection(NaN, 70, 0.5, TODAY)).toEqual([])
  })
})

// ─── Direction-specific rate options ─────────────────────────────────────────

describe('LOSS_RATE_OPTIONS_KG', () => {
  test('RATE_OPTIONS_KG is the same reference as LOSS_RATE_OPTIONS_KG', () => {
    expect(RATE_OPTIONS_KG).toBe(LOSS_RATE_OPTIONS_KG)
  })

  test('has 5 options', () => expect(LOSS_RATE_OPTIONS_KG.length).toBe(5))

  test('max is 1.0 kg/week', () => {
    expect(LOSS_RATE_OPTIONS_KG[LOSS_RATE_OPTIONS_KG.length - 1]).toBe(1.0)
  })

  test('min is 0.125 kg/week', () => {
    expect(LOSS_RATE_OPTIONS_KG[0]).toBe(0.125)
  })

  test('all values positive and ascending', () => {
    for (let i = 1; i < LOSS_RATE_OPTIONS_KG.length; i++) {
      expect(LOSS_RATE_OPTIONS_KG[i]).toBeGreaterThan(LOSS_RATE_OPTIONS_KG[i - 1])
    }
  })
})

describe('GAIN_RATE_OPTIONS_KG', () => {
  test('max is 0.5 kg/week (gain capped)', () => {
    expect(GAIN_RATE_OPTIONS_KG[GAIN_RATE_OPTIONS_KG.length - 1]).toBe(0.5)
  })

  test('has 3 options', () => expect(GAIN_RATE_OPTIONS_KG.length).toBe(3))

  test('min is 0.125 kg/week', () => {
    expect(GAIN_RATE_OPTIONS_KG[0]).toBe(0.125)
  })

  test('no value exceeds 0.5 kg/week', () => {
    GAIN_RATE_OPTIONS_KG.forEach(r => expect(r).toBeLessThanOrEqual(0.5))
  })

  test('all values positive and ascending', () => {
    for (let i = 1; i < GAIN_RATE_OPTIONS_KG.length; i++) {
      expect(GAIN_RATE_OPTIONS_KG[i]).toBeGreaterThan(GAIN_RATE_OPTIONS_KG[i - 1])
    }
  })

  test('gain options are a subset of loss options', () => {
    GAIN_RATE_OPTIONS_KG.forEach(r => {
      expect(LOSS_RATE_OPTIONS_KG).toContain(r)
    })
  })
})
