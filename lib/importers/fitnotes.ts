/**
 * FitNotes CSV adapter.
 *
 * Verified header (as exported by FitNotes app):
 *   Date,Exercise,Category,Weight (KG),Reps,Distance (KM),Time (Seconds),Comment
 *
 * Notes:
 * - Weight is ALWAYS in kg.
 * - No workout title — derived as "{Category} Day" or "{Date} Workout".
 * - No session grouping — all rows for the same date form one workout.
 * - Set order is inferred from row sequence per exercise per date.
 * - No set type — all sets treated as 'working'.
 * - The same exercise appearing non-consecutively on the same date is treated as
 *   a separate exercise entry (user may have done two distinct blocks of the same
 *   movement separated by other exercises).
 */

import { parseCsv, parseFloatField, parseIntField } from './csv-parser'
import {
  type ParseResult,
  type ParseOptions,
  type ImportedWorkout,
  type ImportedExercise,
  type ImportedSet,
  kmToM,
  capString,
  MAX_ROWS,
  MAX_NOTES_LEN,
  validWeight,
  validReps,
  validDuration,
} from './types'
import { workoutSourceId, workoutContentHash } from './fingerprint'

const REQUIRED_HEADERS = ['Date', 'Exercise', 'Category', 'Weight (KG)', 'Reps'] as const

const LARGE_SESSION_EXERCISE_THRESHOLD = 8

function parseFitNotesDate(raw: string): Date | null {
  if (!raw) return null
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(raw.trim())
  if (!m) return null
  const d = new Date(m[1] + 'T00:00:00')
  return isNaN(d.getTime()) ? null : d
}

export function parse(csvText: string, options: ParseOptions): ParseResult {
  void options  // FitNotes always exports kg
  const warnings: string[] = []
  const errors: string[] = []

  let rows
  try {
    const result = parseCsv(csvText, MAX_ROWS)
    rows = result.rows
    warnings.push(...result.warnings)
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err))
    return { workouts: [], warnings, errors }
  }

  const firstRow = rows[0]
  if (!firstRow) {
    errors.push('No data rows found.')
    return { workouts: [], warnings, errors }
  }
  for (const h of REQUIRED_HEADERS) {
    if (!(h in firstRow)) {
      errors.push(`Missing required column: "${h}". This does not appear to be a FitNotes export.`)
    }
  }
  if (errors.length) return { workouts: [], warnings, errors }

  // Group by date. Within each date, track exercises in order.
  // Non-consecutive appearances of the same exercise name create separate entries.
  const workoutMap = new Map<string, {
    date: Date
    categories: Set<string>
    exercises: ImportedExercise[]    // ordered; may contain duplicate sourceName entries
    lastExerciseName: string | null  // for consecutive tracking
  }>()

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    const rowNum = i + 2

    const rawDate = row['Date'] ?? ''
    const exerciseName = capString(row['Exercise'] ?? '', 200).trim()
    const category = capString(row['Category'] ?? '', 100).trim()
    const weightRaw = row['Weight (KG)'] ?? ''
    const repsRaw = row['Reps'] ?? ''
    const distanceRaw = row['Distance (KM)'] ?? ''
    const durationRaw = row['Time (Seconds)'] ?? ''
    const commentRaw = capString(row['Comment'] ?? '', MAX_NOTES_LEN)

    if (!rawDate && !exerciseName) continue

    const date = parseFitNotesDate(rawDate)
    if (!date) {
      warnings.push(`Row ${rowNum}: unrecognized date "${rawDate}" — row skipped.`)
      continue
    }
    if (!exerciseName) {
      warnings.push(`Row ${rowNum}: missing exercise name — row skipped.`)
      continue
    }

    const dateStr = date.toISOString().slice(0, 10)

    if (!workoutMap.has(dateStr)) {
      workoutMap.set(dateStr, {
        date,
        categories: new Set(),
        exercises: [],
        lastExerciseName: null,
      })
    }
    const workout = workoutMap.get(dateStr)!

    if (category) workout.categories.add(category)

    // Consecutive grouping: if same exercise as last row, append to current entry.
    // If different (or first), create a new entry.
    let exercise: ImportedExercise
    if (workout.lastExerciseName === exerciseName && workout.exercises.length > 0) {
      exercise = workout.exercises[workout.exercises.length - 1]
    } else {
      exercise = { sourceName: exerciseName, sets: [] }
      workout.exercises.push(exercise)
    }
    workout.lastExerciseName = exerciseName

    let weightKg: number | null = null
    const rawWeight = parseFloatField(weightRaw, 'Weight (KG)', warnings, rowNum)
    if (rawWeight !== undefined) {
      if (validWeight(rawWeight)) weightKg = rawWeight
      else warnings.push(`Row ${rowNum}: weight ${rawWeight} kg out of range — set to null.`)
    }

    let reps: number | null = null
    const rawReps = parseIntField(repsRaw, 'Reps', warnings, rowNum)
    if (rawReps !== undefined) {
      if (validReps(rawReps)) reps = rawReps
      else warnings.push(`Row ${rowNum}: reps ${rawReps} out of range — set to null.`)
    }

    let distanceM: number | null = null
    const rawDist = parseFloatField(distanceRaw, 'Distance (KM)', warnings, rowNum)
    if (rawDist !== undefined && rawDist > 0) {
      distanceM = kmToM(rawDist)
    }

    let durationSecs: number | null = null
    const rawDur = parseIntField(durationRaw, 'Time (Seconds)', warnings, rowNum)
    if (rawDur !== undefined) {
      if (validDuration(rawDur)) durationSecs = rawDur
      else warnings.push(`Row ${rowNum}: duration ${rawDur}s out of range — set to null.`)
    }

    const set: ImportedSet = {
      order: exercise.sets.length + 1,
      weightKg,
      reps,
      durationSecs,
      distanceM,
      rpe: null,
      notes: commentRaw || null,
      setType: 'working',
    }
    exercise.sets.push(set)
  }

  // FitNotes cannot distinguish multiple sessions on the same day — always disclose.
  warnings.push(
    'FitNotes exports group all exercises on the same day into one session. ' +
    'Multiple sessions on the same day cannot be distinguished and are merged into one workout.'
  )

  const workouts: ImportedWorkout[] = []
  for (const [dateStr, wk] of workoutMap) {
    const exerciseNames = wk.exercises.map(e => e.sourceName)

    // Additional warning when suspiciously many exercises suggest merged sessions
    if (wk.exercises.length > LARGE_SESSION_EXERCISE_THRESHOLD) {
      warnings.push(
        `${dateStr}: ${wk.exercises.length} exercises on one date — this day may contain merged sessions.`
      )
    }

    // Derive workout title from categories
    const catList = [...wk.categories]
    const title = catList.length === 1
      ? `${catList[0]} Day`
      : catList.length > 1
        ? `${catList.slice(0, 2).join(' & ')} Day`
        : `${dateStr} Workout`

    const setCount    = wk.exercises.reduce((n, e) => n + e.sets.length, 0)
    const weights     = wk.exercises.flatMap(e => e.sets.map(s => s.weightKg))
    const reps        = wk.exercises.flatMap(e => e.sets.map(s => s.reps))
    const sourceId    = workoutSourceId({ date: dateStr, name: '', exerciseNames, setCount })
    const contentHash = workoutContentHash({ date: dateStr, name: '', exerciseNames, setCount, weights, reps })

    workouts.push({
      sourceId,
      contentHash,
      title,
      startedAt: wk.date,
      endedAt: null,
      durationSecs: null,
      notes: null,
      exercises: wk.exercises,
    })
  }

  workouts.sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())
  return { workouts, warnings, errors }
}
