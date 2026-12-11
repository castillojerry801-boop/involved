import { expect, it } from 'vitest'
import { fillFollowing, initialDraft, type Draft } from '@/lib/training/set-drafts'
import { bestRecords, describeResult, type ResultSet } from '@/lib/trainer/results'

const row = (id: string, targetWeightKg: number | null = null) => ({
  id, setType: 'working', completed: false, targetWeightKg, actualWeightKg: null,
  targetReps: null, targetRepsMin: null, targetRepsMax: null, actualReps: null,
})
const lbs = (kg: number) => String(Math.round(kg * 2.20462 * 10) / 10)
const rows = ['a','b','c','d'].map(id => row(id))
const drafts: Draft[] = rows.map(() => ({ weight: '135', reps: '10' }))
it('shows individual prescriptions before previous results', () => {
  expect([61.24,71.45,81.65].map(kg => initialDraft({ ...row('a', kg), targetRepsMin: 8 }, lbs,
    { actualWeightKg: 40, actualReps: 9 }).weight)).toEqual(['135','157.5','180'])
})
it('uses actuals, then targets, then previous values for pending sets only', () => {
  const prior = { actualWeightKg: 61.24, actualReps: 10 }
  expect(initialDraft(rows[0], lbs, prior)).toEqual({ weight: '135', reps: '10' })
  expect(initialDraft({ ...rows[0], completed: true }, lbs, prior)).toEqual({ weight: '', reps: '' })
  expect(initialDraft({ ...rows[0], targetRepsMin: 8 }, lbs, prior).reps).toBe('8')
  expect(initialDraft({ ...rows[0], targetRepsMin: 8, actualReps: 7 }, lbs, prior).reps).toBe('7')
})
it('changes only subsequent weights and leaves reps intact', () => {
  const next = fillFollowing(rows, [drafts[0], { weight: '150', reps: '10' }, ...drafts.slice(2)], 1, 'weight')
  expect(next).toEqual({ c: {weight:'150', reps:'10'}, d: {weight:'150', reps:'10'} })
})
it('preserves manual changes and completed sets', () => {
  expect(fillFollowing(rows, [{ weight:'150', reps:'9' }, { ...drafts[1], manual:{ weight:true } }, ...drafts.slice(2)], 0, 'weight')).toEqual({})
  expect(fillFollowing([rows[0], {...rows[1], completed:true}], drafts, 0, 'weight', 5)).toEqual({})
})
it('protects progressive prescriptions and warmups', () => {
  expect(fillFollowing([row('a',61.24), row('b',71.45)], [drafts[0], {weight:'157.5',reps:'8'}], 0,'weight')).toEqual({})
  expect(fillFollowing([{...rows[0],setType:'warmup'},rows[1]],drafts,0,'weight',5)).toEqual({})
})
it('supports fractional progressive increments', () => {
  expect(Object.values(fillFollowing(rows,drafts,0,'weight',2.5)).map(d=>d.weight)).toEqual(['137.5','140','142.5'])
})
it('keeps the best PR per session, exercise and metric', () => {
  const pr = { exerciseId:'a', metric:'volume_kg', workoutId:'w', value:'999' }
  const best = {...pr,value:'1837.2'}
  const other = {...pr,workoutId:'w2'}
  expect(bestRecords([pr,best,other])).toEqual([best,other])
})
it('compares the original range and completed work', () => {
  const set = { targetRepsMin:8, targetRepsMax:12, targetWeightKg:'61.24', completed:true, actualWeightKg:'68.04', actualReps:10 } as ResultSet
  expect(describeResult(set,true,lbs)).toBe('135 · 8–12 reps')
  expect(describeResult(set,false,lbs)).toBe('150 · 10 reps')
  expect(describeResult({...set,completed:false},false,lbs)).toBe('Pending')
})
