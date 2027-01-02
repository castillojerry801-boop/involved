import { describe, it, expect } from 'vitest'
import { parseExportDate, sourceCalendarDate } from '@/lib/importers/export-date'
import { parse } from '@/lib/importers/hevy'
describe('source timestamps', () => {
  it('uses the supplied timezone and preserves source day across UTC midnight', () => {
    expect(parseExportDate('2025-01-01 23:00:00', 'America/Denver')?.toISOString()).toBe('2025-01-02T06:00:00.000Z')
    expect(sourceCalendarDate('2025-01-01 23:00:00', new Date()).toISOString()).toBe('2025-01-01T00:00:00.000Z')
  })
  it('rejects spring-forward gaps and picks an earlier fall-back instant', () => {
    expect(parseExportDate('2025-03-09 02:30:00', 'America/Denver')).toBeNull()
    expect(parseExportDate('2025-11-02 01:30:00', 'America/Denver')?.toISOString()).toBe('2025-11-02T07:30:00.000Z')
  })
  it('rejects rollover dates', () => expect(parseExportDate('2025-02-30', 'UTC')).toBeNull())
  it('recognizes day-month Hevy exports with metric headers and end timestamps', () => {
    const csv = 'title,start_time,end_time,description,exercise_title,set_index,set_type,weight_kg,reps,distance_km,duration_seconds,rpe\nPush,"1 Jan 2025, 09:00","1 Jan 2025, 10:00",,Bench Press,0,warmup,40,8,,,'
    const r = parse(csv, { weightUnit: 'lbs', timezone: 'America/Denver' })
    expect(r.errors).toEqual([])
    expect(r.workouts[0].durationSecs).toBe(3600)
    expect(r.workouts[0].exercises[0].sets[0]).toMatchObject({ weightKg: 40, setType: 'warmup' })
  })
})
