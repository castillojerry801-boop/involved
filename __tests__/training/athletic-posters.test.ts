import { describe, expect, it } from 'vitest'
import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { athleticExercises } from '@/lib/exercises/athletic'
import { getGifUrl } from '@/lib/exercises'
import { MOVEMENT_FILTERS, EXTRA_PICKER_MOVEMENT_FILTERS } from '@/lib/training/movement-filters'

describe('athletic poster and movement filter inventory', () => {
  it.each(athleticExercises)('$name has a real local poster', ex => {
    expect(ex.originalVisualPath).toMatch(/^\/originals\/[^/]+\.(png|webp)$/)
    expect(getGifUrl(ex.id)).toBe(ex.originalVisualPath)
    const path = join(process.cwd(), 'public', ex.originalVisualPath!)
    expect(existsSync(path)).toBe(true)
    expect(statSync(path).size).toBeGreaterThan(10_000)
  })

  it('puts arms and shoulders first and offers only one agility filter', () => {
    expect(MOVEMENT_FILTERS.slice(0, 2).map(f => f.id)).toEqual(['fam_arms', 'fam_shoulders'])
    const ids = [...MOVEMENT_FILTERS, ...EXTRA_PICKER_MOVEMENT_FILTERS].map(f => f.id)
    expect(ids.filter(id => id === 'fam_agility')).toHaveLength(1)
    expect(ids).not.toContain('fam_sports_performance')
    expect(new Set(ids).size).toBe(ids.length)
  })
})
