import { describe, test, expect } from 'vitest'
import {
  calcWeightGoalTimeline,
  calcMilestones,
  calcWeeklyProjection,
  RATE_OPTIONS_KG,
  LOSS_RATE_OPTIONS_KG,
  GAIN_RATE_OPTIONS_KG,
  MAX_LOSS_RATE_KG,
  MAX_GAIN_RATE_KG,
  MAX_PROJECTION_ROWS,
  BMI_UNDERWEIGHT_THRESHOLD,
  isValidHeightCm,
  type WeightGoalDirection,
} from '@/lib/calculators/weight-goal'

// Fixed reference date for deterministic projection tests
const TODAY = new Date('2026-01-01T00:00:00Z')
// Standard height for tests that require a valid height (BMI at 70 kg = 24.2, well above 18.5)
const VALID_HEIGHT_CM = 170

// ─── Direction detection ──────────────────────────────────────────────────────

describe('calcWeightGoalTimeline — direction', () => {
  test('current > goal → loss', () => {
    const r = calcWeightGoalTimeline(80, 70, 0.5, TODAY, VALID_HEIGHT_CM)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.direction).toBe<WeightGoalDirection>('loss')
  })

  test('current < goal → gain', () => {
    const r = calcWeightGoalTimeline(60, 75, 0.5, TODAY, VALID_HEIGHT_CM)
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
    const r = calcWeightGoalTimeline(80, 70, 0.5, TODAY, VALID_HEIGHT_CM)
    if (r.ok) expect(r.weeks).toBe(20)
  })

  test('ceiling applied: 10.1 kg diff at 0.5 kg/week → 21 weeks', () => {
    const r = calcWeightGoalTimeline(80.1, 70, 0.5, TODAY, VALID_HEIGHT_CM)
    if (r.ok) expect(r.weeks).toBe(21)
  })

  test('gain at 1.0 kg/week exceeds MAX_GAIN_RATE_KG → error rate_too_high', () => {
    // 65→70 is gain; 1.0 kg/week > MAX_GAIN_RATE_KG (0.5)
    const r = calcWeightGoalTimeline(65, 70, 1.0, TODAY)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('rate_too_high')
  })

  test('very gradual: 1 kg diff at 0.125 kg/week → 8 weeks', () => {
    const r = calcWeightGoalTimeline(80, 79, 0.125, TODAY, VALID_HEIGHT_CM)
    if (r.ok) expect(r.weeks).toBe(8)
  })

  test('weightDiffKg is the absolute difference', () => {
    const r = calcWeightGoalTimeline(80, 70, 0.5, TODAY, VALID_HEIGHT_CM)
    if (r.ok) expect(r.weightDiffKg).toBeCloseTo(10, 5)
  })

  test('weightDiffKg is absolute for gain direction too', () => {
    const r = calcWeightGoalTimeline(60, 70, 0.5, TODAY, VALID_HEIGHT_CM)
    if (r.ok) expect(r.weightDiffKg).toBeCloseTo(10, 5)
  })
})

// ─── Projected date ───────────────────────────────────────────────────────────

describe('calcWeightGoalTimeline — projected date', () => {
  test('20 weeks adds exactly 140 days', () => {
    const r = calcWeightGoalTimeline(80, 70, 0.5, TODAY, VALID_HEIGHT_CM)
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
    const loss = calcWeightGoalTimeline(80, 70, 0.5, TODAY, VALID_HEIGHT_CM)
    const gain = calcWeightGoalTimeline(70, 80, 0.5, TODAY, VALID_HEIGHT_CM)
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

// ─── Direction-specific rate caps ─────────────────────────────────────────────

describe('MAX_LOSS_RATE_KG / MAX_GAIN_RATE_KG constants', () => {
  test('MAX_LOSS_RATE_KG is 1.0', () => expect(MAX_LOSS_RATE_KG).toBe(1.0))
  test('MAX_GAIN_RATE_KG is 0.5', () => expect(MAX_GAIN_RATE_KG).toBe(0.5))
  test('MAX_LOSS_RATE_KG matches the last loss rate option', () => {
    expect(MAX_LOSS_RATE_KG).toBe(LOSS_RATE_OPTIONS_KG[LOSS_RATE_OPTIONS_KG.length - 1])
  })
  test('MAX_GAIN_RATE_KG matches the last gain rate option', () => {
    expect(MAX_GAIN_RATE_KG).toBe(GAIN_RATE_OPTIONS_KG[GAIN_RATE_OPTIONS_KG.length - 1])
  })
})

describe('calcWeightGoalTimeline — direction-specific rate validation', () => {
  test('loss at exactly MAX_LOSS_RATE_KG (1.0) → ok (boundary)', () => {
    const r = calcWeightGoalTimeline(80, 70, 1.0, TODAY, VALID_HEIGHT_CM)
    expect(r.ok).toBe(true)
  })

  test('loss at 1.01 kg/week → error rate_too_high', () => {
    const r = calcWeightGoalTimeline(80, 70, 1.01, TODAY)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('rate_too_high')
  })

  test('gain at exactly MAX_GAIN_RATE_KG (0.5) → ok (boundary)', () => {
    const r = calcWeightGoalTimeline(70, 80, 0.5, TODAY, VALID_HEIGHT_CM)
    expect(r.ok).toBe(true)
  })

  test('gain at 0.51 kg/week → error rate_too_high', () => {
    const r = calcWeightGoalTimeline(70, 80, 0.51, TODAY)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('rate_too_high')
  })

  test('maintain direction bypasses rate cap check entirely', () => {
    // Rate 2.0 would fail direction-specific validation, but direction is maintain
    const r = calcWeightGoalTimeline(70, 70, 2.0, TODAY)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.direction).toBe('maintain')
  })
})

// ─── maxRows capping in calcWeeklyProjection ──────────────────────────────────

describe('calcWeeklyProjection — maxRows cap enforcement', () => {
  // 100 kg diff at 0.125 kg/week = 800 total weeks
  test('maxRows = Infinity → at most MAX_PROJECTION_ROWS (104) rows', () => {
    const rows = calcWeeklyProjection(200, 100, 0.125, TODAY, Infinity)
    expect(rows.length).toBeLessThanOrEqual(MAX_PROJECTION_ROWS)
  })

  test('maxRows = 200 (above 104 cap) → at most MAX_PROJECTION_ROWS rows', () => {
    const rows = calcWeeklyProjection(200, 100, 0.125, TODAY, 200)
    expect(rows.length).toBe(MAX_PROJECTION_ROWS)
  })

  test('maxRows = NaN → falls back to MAX_PROJECTION_ROWS', () => {
    const rows = calcWeeklyProjection(200, 100, 0.125, TODAY, NaN)
    expect(rows.length).toBe(MAX_PROJECTION_ROWS)
  })

  test('maxRows = -1 → falls back to MAX_PROJECTION_ROWS', () => {
    const rows = calcWeeklyProjection(200, 100, 0.125, TODAY, -1)
    expect(rows.length).toBe(MAX_PROJECTION_ROWS)
  })

  test('maxRows = 0 → falls back to MAX_PROJECTION_ROWS', () => {
    const rows = calcWeeklyProjection(200, 100, 0.125, TODAY, 0)
    expect(rows.length).toBe(MAX_PROJECTION_ROWS)
  })

  test('maxRows = 50 (below total and below 104) → 50 rows', () => {
    const rows = calcWeeklyProjection(200, 100, 0.125, TODAY, 50)
    expect(rows.length).toBe(50)
  })

  test('total weeks < maxRows cap → returns total weeks (not capped)', () => {
    // 10 kg diff at 0.5 kg/week = 20 total weeks
    const rows = calcWeeklyProjection(80, 70, 0.5, TODAY, 200)
    expect(rows.length).toBe(20)
  })
})

// ─── Invalid start date / today ───────────────────────────────────────────────

describe('calcWeeklyProjection — invalid startDate', () => {
  test('new Date(NaN) → empty array', () => {
    const rows = calcWeeklyProjection(80, 70, 0.5, new Date(NaN))
    expect(rows).toEqual([])
  })
})

describe('calcMilestones — invalid today', () => {
  test('new Date(NaN) → empty array', () => {
    const ms = calcMilestones(80, 70, 0.5, new Date(NaN))
    expect(ms).toEqual([])
  })
})

describe('calcWeightGoalTimeline — invalid today date', () => {
  test('new Date(NaN) → error invalid_start_date (no silent fallback)', () => {
    const r = calcWeightGoalTimeline(80, 70, 0.5, new Date(NaN), VALID_HEIGHT_CM)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('invalid_start_date')
  })
})

// ─── MAINTAIN_THRESHOLD consistency ──────────────────────────────────────────

describe('maintenance threshold consistency across helpers', () => {
  const DELTA = 0.03  // below 0.05 threshold

  test('calcWeightGoalTimeline: diff 0.03 → maintain', () => {
    const r = calcWeightGoalTimeline(70, 70 + DELTA, 0.5, TODAY)
    if (r.ok) expect(r.direction).toBe('maintain')
  })

  test('calcMilestones: diff 0.03 → empty array', () => {
    expect(calcMilestones(70, 70 + DELTA, 0.5, TODAY)).toEqual([])
  })

  test('calcWeeklyProjection: diff 0.03 → empty array', () => {
    expect(calcWeeklyProjection(70, 70 + DELTA, 0.5, TODAY)).toEqual([])
  })

  test('all three treat 0.04 kg as maintain/empty', () => {
    const timeline = calcWeightGoalTimeline(70, 70.04, 0.5, TODAY)
    if (timeline.ok) expect(timeline.direction).toBe('maintain')
    expect(calcMilestones(70, 70.04, 0.5, TODAY)).toEqual([])
    expect(calcWeeklyProjection(70, 70.04, 0.5, TODAY)).toEqual([])
  })

  test('boundary: absDiff = exactly 0.05 → maintain/empty in all three helpers', () => {
    // calcWeightGoalTimeline: diff > MAINTAIN_THRESHOLD is strictly > 0.05, so 0.05 → maintain
    const timeline = calcWeightGoalTimeline(70, 70.05, 0.5, TODAY)
    if (timeline.ok) expect(timeline.direction).toBe('maintain')
    // helpers use <=, so 0.05 → empty
    expect(calcMilestones(70, 70.05, 0.5, TODAY)).toEqual([])
    expect(calcWeeklyProjection(70, 70.05, 0.5, TODAY)).toEqual([])
  })
})

// ─── Non-finite weeks / invalid projected date ────────────────────────────────

describe('calcWeightGoalTimeline — non-finite and unrepresentable durations', () => {
  test('subnormal rate (Number.MIN_VALUE) → error invalid_rate (weeks = Infinity)', () => {
    // Height is provided so the check reaches the weeks computation (goal 70 kg @ 170 cm = BMI 24.2)
    const r = calcWeightGoalTimeline(80, 70, Number.MIN_VALUE, TODAY, VALID_HEIGHT_CM)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('invalid_rate')
  })

  test('rate that produces astronomically large but finite weeks → error invalid_rate', () => {
    // 445 kg diff / 1e-10 kg/week ≈ 4.45e12 weeks → exceeds JS Date range (~14.3M weeks)
    // goal 55 kg @ 170 cm = BMI 19.0, above underweight threshold
    const r = calcWeightGoalTimeline(500, 55, 1e-10, TODAY, VALID_HEIGHT_CM)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('invalid_rate')
  })

  test('standard rate produces a valid projected date', () => {
    const r = calcWeightGoalTimeline(80, 70, 0.5, TODAY, VALID_HEIGHT_CM)
    expect(r.ok).toBe(true)
    if (r.ok) expect(Number.isFinite(r.projectedDate.getTime())).toBe(true)
  })
})

describe('calcMilestones — non-finite week counts', () => {
  test('subnormal rate → empty array (consistent with calcWeightGoalTimeline rejection)', () => {
    expect(calcMilestones(80, 70, Number.MIN_VALUE, TODAY)).toEqual([])
  })
})

describe('calcWeeklyProjection — non-finite week counts', () => {
  test('subnormal rate → empty array (consistent with calcWeightGoalTimeline rejection)', () => {
    expect(calcWeeklyProjection(80, 70, Number.MIN_VALUE, TODAY)).toEqual([])
  })
})

// ─── isValidHeightCm ─────────────────────────────────────────────────────────

describe('isValidHeightCm', () => {
  test('50 → valid (lower boundary)', () => expect(isValidHeightCm(50)).toBe(true))
  test('300 → valid (upper boundary)', () => expect(isValidHeightCm(300)).toBe(true))
  test('170 → valid', () => expect(isValidHeightCm(170)).toBe(true))
  test('49 → invalid (below lower boundary)', () => expect(isValidHeightCm(49)).toBe(false))
  test('301 → invalid (above upper boundary)', () => expect(isValidHeightCm(301)).toBe(false))
  test('0 → invalid', () => expect(isValidHeightCm(0)).toBe(false))
  test('NaN → invalid', () => expect(isValidHeightCm(NaN)).toBe(false))
  test('Infinity → invalid', () => expect(isValidHeightCm(Infinity)).toBe(false))
})

// ─── Underweight goal screening ───────────────────────────────────────────────

describe('BMI_UNDERWEIGHT_THRESHOLD', () => {
  test('is 18.5', () => expect(BMI_UNDERWEIGHT_THRESHOLD).toBe(18.5))
})

describe('calcWeightGoalTimeline — underweight goal screening', () => {
  // Person: 170 cm tall. Healthy BMI ≥ 18.5 → weight ≥ 18.5 × 1.70² = 53.5 kg
  const heightCm = 170
  const healthyGoalKg  = 54    // BMI = 54 / 1.7² = 18.69 → ok
  const underweightGoalKg = 50 // BMI = 50 / 1.7² = 17.30 → rejected

  test('goal BMI ≥ 18.5 with valid height → ok', () => {
    const r = calcWeightGoalTimeline(70, healthyGoalKg, 0.5, TODAY, heightCm)
    expect(r.ok).toBe(true)
  })

  test('goal BMI < 18.5 with valid height → error underweight_goal', () => {
    const r = calcWeightGoalTimeline(70, underweightGoalKg, 0.5, TODAY, heightCm)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('underweight_goal')
  })

  test('error message contains the computed BMI value', () => {
    const r = calcWeightGoalTimeline(70, underweightGoalKg, 0.5, TODAY, heightCm)
    if (!r.ok) expect(r.message).toContain('17.')
  })

  test('no height provided → error missing_height (screening never bypassed)', () => {
    const r = calcWeightGoalTimeline(70, underweightGoalKg, 0.5, TODAY)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('missing_height')
  })

  test('invalid height provided → error missing_height (out-of-range height never bypasses)', () => {
    // 10 cm is below the 50 cm minimum accepted by isValidHeightCm
    const r = calcWeightGoalTimeline(70, underweightGoalKg, 0.5, TODAY, 10)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('missing_height')
  })

  test('maintain direction bypasses underweight check', () => {
    // Current weight is underweight but direction is maintain (no change)
    const r = calcWeightGoalTimeline(underweightGoalKg, underweightGoalKg, 0.5, TODAY, heightCm)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.direction).toBe('maintain')
  })

  test('gain direction toward an underweight goal is also blocked', () => {
    // Starting at 45 kg (very low), gaining to 50 kg (still underweight for 170 cm)
    const r = calcWeightGoalTimeline(45, underweightGoalKg, 0.25, TODAY, heightCm)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('underweight_goal')
  })

  test('boundary: goal BMI exactly at 18.5 → ok', () => {
    // BMI 18.5 at 170 cm → weight = 18.5 × 1.7² = 53.465 kg
    const boundaryKg = Math.ceil(18.5 * 1.70 * 1.70 * 100) / 100  // rounds up → BMI just above 18.5
    const r = calcWeightGoalTimeline(70, boundaryKg, 0.5, TODAY, heightCm)
    expect(r.ok).toBe(true)
  })
})

// ─── height now required for non-maintain directions ─────────────────────────

describe('calcWeightGoalTimeline — height required for non-maintain directions', () => {
  test('loss direction with no height → error missing_height', () => {
    const r = calcWeightGoalTimeline(80, 70, 0.5, TODAY)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('missing_height')
  })

  test('gain direction with no height → error missing_height', () => {
    const r = calcWeightGoalTimeline(60, 70, 0.5, TODAY)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('missing_height')
  })

  test('height out of valid range → error missing_height', () => {
    const r = calcWeightGoalTimeline(80, 70, 0.5, TODAY, 301)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('missing_height')
  })

  test('maintain direction with no height → ok (BMI screening irrelevant)', () => {
    const r = calcWeightGoalTimeline(70, 70, 0.5, TODAY)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.direction).toBe('maintain')
  })

  test('missing_height error message mentions valid range', () => {
    const r = calcWeightGoalTimeline(80, 70, 0.5, TODAY)
    if (!r.ok) expect(r.message).toMatch(/50.*300|20.*118/)
  })
})

// ─── invalid_start_date ───────────────────────────────────────────────────────

describe('calcWeightGoalTimeline — invalid_start_date', () => {
  test('maintain direction with invalid today → error invalid_start_date', () => {
    const r = calcWeightGoalTimeline(70, 70, 0.5, new Date(NaN))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('invalid_start_date')
  })

  test('invalid today fires before the direction check', () => {
    // Rate 2.0 would be valid for maintain but today is checked first
    const r = calcWeightGoalTimeline(70, 70, 2.0, new Date(NaN))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toBe('invalid_start_date')
  })
})

// ─── calcMilestones — date overflow in generated milestone dates ──────────────

describe('calcMilestones — date overflow in generated milestone dates', () => {
  test('rate producing finite totalWeeks but overflowing milestone dates → empty array', () => {
    // 445 kg diff / 1e-10 rate ≈ 4.45e12 weeks; 4.45e12 × 7 days exceeds JS Date range
    expect(calcMilestones(500, 55, 1e-10, TODAY)).toEqual([])
  })
})

describe('calcWeeklyProjection — date overflow in generated dates', () => {
  test('rate producing finite totalWeeks but overflowing dates → empty array', () => {
    // Same scenario as calcMilestones: 445 kg diff / 1e-10 ≈ 4.45e12 weeks overflows
    expect(calcWeeklyProjection(500, 55, 1e-10, TODAY)).toEqual([])
  })
})
