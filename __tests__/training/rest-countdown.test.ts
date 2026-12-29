import { afterEach, describe, expect, it, vi } from 'vitest'
import { readRestCountdown, remainingRestSeconds, saveRestCountdown, startRestCountdown } from '@/lib/training/rest-countdown'

afterEach(() => vi.unstubAllGlobals())

describe('workout rest countdown', () => {
  it('catches up after time away without running an interval for each second', () => {
    const timer = startRestCountdown(90, 1_000)
    expect(remainingRestSeconds(timer, 31_000)).toBe(60)
    expect(remainingRestSeconds(timer, 90_999)).toBe(1)
    expect(remainingRestSeconds(timer, 91_000)).toBe(0)
    expect(remainingRestSeconds(timer, 180_000)).toBe(0)
  })

  it('expires immediately when rest is zero seconds', () => {
    const timer = startRestCountdown(0, 1_000)
    expect(remainingRestSeconds(timer, 1_000)).toBe(0)
    expect(remainingRestSeconds(timer, 1_001)).toBe(0)
    expect(remainingRestSeconds(timer, 999_999)).toBe(0)
  })

  it('restores the same deadline for the same workout and clears it on dismissal', () => {
    const values = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    })
    saveRestCountdown('leg-day', startRestCountdown(90, 1_000))
    const restored = readRestCountdown('leg-day')
    expect(restored).toEqual({ seconds: 90, endsAt: 91_000 })
    expect(remainingRestSeconds(restored!, 31_000)).toBe(60)
    expect(readRestCountdown('another-workout')).toBeNull()
    saveRestCountdown('leg-day', startRestCountdown(30, 31_000))
    expect(readRestCountdown('leg-day')).toEqual({ seconds: 30, endsAt: 61_000 })
    saveRestCountdown('leg-day', null)
    expect(readRestCountdown('leg-day')).toBeNull()
  })
})
