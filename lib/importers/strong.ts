/**
 * Strong CSV adapter.
 *
 * Verified header (as exported by Strong app):
 *   Date,Workout Name,Exercise Name,Set Order,Weight,Reps,RPE,Notes,Workout Notes,Distance,Seconds
 *
 * Notes:
 * - Weight unit depends on the user's Strong app setting (not labelled in export) — caller must supply.
 * - Date format: "YYYY-MM-DD HH:MM:SS" (includes start time).
 * - No Set Type column — all sets treated as 'working'.
 * - Distance is in miles.
 * - Multiple workouts on the same date are distinguished by Workout Name.
 */

import { parseCsv, parseFloatField, parseIntField } from './csv-parser'
import {
  type ParseResult,
  type ParseOptions,
  type ImportedWorkout,
  type ImportedExercise,
  type ImportedSet,
  workoutSourceId,
  lbsToKg,
  milesToM,
  capString,
  MAX_ROWS,
  MAX_NOTES_LEN,
  validWeight,
  validReps,
  validDuration,
  validRpe,
} from './types'

const REQUIRED_HEADERS = [
  'Date',
  'Workout Name',
  'Exercise Name',
  'Set Order',
  'Weight',
  'Reps',
] as const

function parseStrongDate(raw: string): Date | null {
  if (!raw) return null
  const trimmed = raw.trim()
  // "YYYY-MM-DD HH:MM:SS"
  const m = /^(\d{4}-\d{2}-\d{2})(?:\s+(\d{2}:\d{2}:\d{2}))?/.exec(trimmed)
  if (!m) return null
  const d = new Date(m[1] + 'T' + (m[2] ?? '00:00:00'))
  return isNaN(d.getTime()) ? null : d
}

export function parse(csvText: string, options: ParseOptions): ParseResult {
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
      errors.push(`Missing required column: "${h}". This does not appear to be a Strong export.`)
    }
  }
  if (errors.length) return { workouts: [], warnings, errors }

  const workoutMap = new Map<string, {
    startedAt: Date
    name: string
    workoutNotes: string
    exercises: Map<string, ImportedExercise>
    exerciseOrder: string[]
  }>()

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    const rowNum = i + 2

    const rawDate = row['Date'] ?? ''
    const workoutName = capString(row['Workout Name'] ?? '', 200).trim() || 'Imported Workout'
    const exerciseName = capString(row['Exercise Name'] ?? '', 200).trim()
    const setOrderRaw = row['Set Order'] ?? ''
    const weightRaw = row['Weight'] ?? ''
    const repsRaw = row['Reps'] ?? ''
    const rpeRaw = row['RPE'] ?? ''
    const notesRaw = capString(row['Notes'] ?? '', MAX_NOTES_LEN)
    const workoutNotesRaw = capString(row['Workout Notes'] ?? '', MAX_NOTES_LEN)
    const distanceRaw = row['Distance'] ?? ''
    const durationRaw = row['Seconds'] ?? ''

    if (!rawDate && !exerciseName) continue

    const startedAt = parseStrongDate(rawDate)
    if (!startedAt) {
      warnings.push(`Row ${rowNum}: unrecognized date "${rawDate}" — row skipped.`)
      continue
    }
    if (!exerciseName) {
      warnings.push(`Row ${rowNum}: missing exercise name — row skipped.`)
      continue
    }

    const dateStr = startedAt.toISOString().slice(0, 10)
    const workoutKey = `${dateStr}|${workoutName}`

    if (!workoutMap.has(workoutKey)) {
      workoutMap.set(workoutKey, {
        startedAt,
        name: workoutName,
        workoutNotes: workoutNotesRaw,
        exercises: new Map(),
        exerciseOrder: [],
      })
    }
    const workout = workoutMap.get(workoutKey)!
    if (!workout.workoutNotes && workoutNotesRaw) workout.workoutNotes = workoutNotesRaw

    if (!workout.exercises.has(exerciseName)) {
      workout.exercises.set(exerciseName, { sourceName: exerciseName, sets: [] })
      workout.exerciseOrder.push(exerciseName)
    }
    const exercise = workout.exercises.get(exerciseName)!

    const setOrder = parseIntField(setOrderRaw, 'Set Order', warnings, rowNum) ?? exercise.sets.length + 1

    let weightKg: number | null = null
    const rawWeight = parseFloatField(weightRaw, 'Weight', warnings, rowNum)
    if (rawWeight !== undefined) {
      const converted = options.weightUnit === 'lbs' ? lbsToKg(rawWeight) : rawWeight
      if (validWeight(converted)) {
        weightKg = converted
      } else {
        warnings.push(`Row ${rowNum}: weight ${converted} kg out of range — set to null.`)
      }
    }

    let reps: number | null = null
    const rawReps = parseIntField(repsRaw, 'Reps', warnings, rowNum)
    if (rawReps !== undefined) {
      if (validReps(rawReps)) reps = rawReps
      else warnings.push(`Row ${rowNum}: reps ${rawReps} out of range — set to null.`)
    }

    let rpe: number | null = null
    const rawRpe = parseFloatField(rpeRaw, 'RPE', warnings, rowNum)
    if (rawRpe !== undefined) {
      if (validRpe(rawRpe)) rpe = rawRpe
      else warnings.push(`Row ${rowNum}: RPE ${rawRpe} out of range — set to null.`)
    }

    let distanceM: number | null = null
    const rawDist = parseFloatField(distanceRaw, 'Distance', warnings, rowNum)
    if (rawDist !== undefined && rawDist > 0) {
      distanceM = milesToM(rawDist)
    }

    let durationSecs: number | null = null
    const rawDur = parseIntField(durationRaw, 'Seconds', warnings, rowNum)
    if (rawDur !== undefined) {
      if (validDuration(rawDur)) durationSecs = rawDur
      else warnings.push(`Row ${rowNum}: duration ${rawDur}s out of range — set to null.`)
    }

    const set: ImportedSet = {
      order: setOrder,
      weightKg,
      reps,
      durationSecs,
      distanceM,
      rpe,
      notes: notesRaw || null,
      setType: 'working',
    }
    exercise.sets.push(set)
  }

  const workouts: ImportedWorkout[] = []
  for (const [, wk] of workoutMap) {
    const exerciseNames = wk.exerciseOrder
    const exercises: ImportedExercise[] = exerciseNames.map(n => wk.exercises.get(n)!)
    const dateStr = wk.startedAt.toISOString().slice(0, 10)
    const setCount = exercises.reduce((n, e) => n + e.sets.length, 0)
    const sourceId = workoutSourceId({ date: dateStr, name: wk.name, exerciseNames, setCount })

    workouts.push({
      sourceId,
      title: wk.name,
      startedAt: wk.startedAt,
      endedAt: null,
      durationSecs: null,
      notes: wk.workoutNotes || null,
      exercises,
    })
  }

  workouts.sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())
  return { workouts, warnings, errors }
}
