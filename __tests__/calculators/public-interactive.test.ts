import { describe, expect, it } from 'vitest'
import { adjustPublicMacros, macroCalorieContributions, tdeeAllLevels } from '@/lib/calculators/public-interactive'
describe('public informational calculator', () => {
  const current = { proteinG: 150, carbG: 200, fatG: 80 }
  const budget = macroCalorieContributions(current.proteinG, current.carbG, current.fatG).totalKcal
  it('compares all activity levels', () => {
    const levels = tdeeAllLevels(1800)
    expect(levels).toHaveLength(5)
    expect(levels.map(l => l.tdee)).toEqual([2160, 2475, 2790, 3105, 3420])
    expect(tdeeAllLevels(-1)).toEqual([])
  })
  it.each(['protein', 'carb', 'fat'] as const)('adjusts %s without mutating input', field => {
    const next = adjustPublicMacros(budget, current, field, 100)
    expect(next).not.toEqual(current)
    expect(next).not.toBe(current)
    expect(Object.values(next).every(v => v > 0)).toBe(true)
    expect(Math.abs(macroCalorieContributions(next.proteinG,next.carbG,next.fatG).totalKcal-budget)).toBeLessThanOrEqual(9)
    expect(current).toEqual({proteinG:150,carbG:200,fatG:80})
  })
  it.each([0, -1, NaN, Infinity, 530, 1000000])('rejects impossible or invalid edits %s', grams => {
    expect(adjustPublicMacros(budget,current,'protein',grams)).toBe(current)
  })
})
