/**
 * Hevy CSV adapter.
 *
 * Verified header (as exported by Hevy app):
 *   Workout Date,Workout Name,Exercise Name,Set Order,Weight,Reps,
 *   Distance,Duration,Notes,Workout Notes,RPE,Set Type
 *
 * Notes:
 * - Weight unit depends on the user's Hevy setting (not labelled in export) — caller must supply.
 * - Date format: "Jan 1 2025" (MMM D YYYY) or ISO variants.
 * - Set Type values: Normal → working, Warm Up → warmup, Drop Set → drop, Failure → failure.
 * - Distance unit is not labelled either; we treat it as km by default (caller may override if needed).
 */

import { parseCsv, parseFloatField, parseIntField } from './csv-parser'
import {
  type ParseResult,
  type ParseOptions,
  type ImportedWorkout,
  type ImportedExercise,
  type ImportedSet,
  type ImportedSetType,
  workoutSourceId,
  lbsToKg,
  kmToM,
  capString,
  MAX_ROWS,
  MAX_NOTES_LEN,
  validWeight,
  validReps,
  validDuration,
  validRpe,
} from './types'

const REQUIRED_HEADERS = [
  'Workout Date',
  'Workout Name',
  'Exercise Name',
  'Set Order',
  'Weight',
  'Reps',
  'Set Type',
] as const

function parseHevyDate(raw: string): Date | null {
  if (!raw) return null
  const trimmed = raw.trim()

  // "Jan 1 2025" / "Jan 01 2025" / "Jan 1 2025 09:30 AM" / "Jan 01 2025 14:05:00"
  const mmmDY = /^([A-Za-z]{3})\s+(\d{1,2})\s+(\d{4})(?:\s+(\d{1,2}:\d{2}(?::\d{2})?(?:\s*[APap][Mm])?))?/.exec(trimmed)
  if (mmmDY) {
    const dateStr = `${mmmDY[1]} ${mmmDY[2]}, ${mmmDY[3]}`
    const timeStr = mmmDY[4] ? ` ${mmmDY[4]}` : ''
    const d = new Date(dateStr + timeStr)
    if (!isNaN(d.getTime())) return d
    // If time parse failed, fall back to date-only
    const d2 = new Date(dateStr)
    if (!isNaN(d2.getTime())) return d2
  }

  // ISO date: YYYY-MM-DD or YYYY-MM-DD HH:MM:SS
  const iso = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2})?))?/.exec(trimmed)
  if (iso) {
    const d = new Date(iso[1] + 'T' + (iso[2] ?? '00:00:00'))
    if (!isNaN(d.getTime())) return d
  }

  return null
}

function parseSetType(raw: string): ImportedSetType {
  switch (raw.trim().toLowerCase()) {
    case 'warm up':    return 'warmup'
    case 'drop set':   return 'drop'
    case 'failure':    return 'failure'
    default:           return 'working'
  }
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

  // Header validation
  const firstRow = rows[0]
  if (!firstRow) {
    errors.push('No data rows found.')
    return { workouts: [], warnings, errors }
  }
  for (const h of REQUIRED_HEADERS) {
    if (!(h in firstRow)) {
      errors.push(`Missing required column: "${h}". This does not appear to be a Hevy export.`)
    }
  }
  if (errors.length) return { workouts: [], warnings, errors }

  // Group rows into workouts (by date + workout name)
  const workoutMap = new Map<string, {
    date: Date
    name: string
    notes: string
    exercises: Map<string, ImportedExercise>
    exerciseOrder: string[]
  }>()

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    const rowNum = i + 2  // 1-based, +1 for header

    const rawDate = row['Workout Date'] ?? ''
    const workoutName = capString(row['Workout Name'] ?? '', 200).trim() || 'Imported Workout'
    const exerciseName = capString(row['Exercise Name'] ?? '', 200).trim()
    const setOrderRaw = row['Set Order'] ?? ''
    const weightRaw = row['Weight'] ?? ''
    const repsRaw = row['Reps'] ?? ''
    const distanceRaw = row['Distance'] ?? ''
    const durationRaw = row['Duration'] ?? ''
    const notesRaw = capString(row['Notes'] ?? '', MAX_NOTES_LEN)
    const workoutNotesRaw = capString(row['Workout Notes'] ?? '', MAX_NOTES_LEN)
    const rpeRaw = row['RPE'] ?? ''
    const setTypeRaw = row['Set Type'] ?? ''

    // Skip blank rows
    if (!rawDate && !exerciseName && !workoutName.trim()) continue

    const date = parseHevyDate(rawDate)
    if (!date) {
      warnings.push(`Row ${rowNum}: unrecognized date "${rawDate}" — row skipped.`)
      continue
    }
    if (!exerciseName) {
      warnings.push(`Row ${rowNum}: missing exercise name — row skipped.`)
      continue
    }

    const dateStr = date.toISOString().slice(0, 10)
    const workoutKey = `${dateStr}|${workoutName}`

    if (!workoutMap.has(workoutKey)) {
      workoutMap.set(workoutKey, {
        date,
        name: workoutName,
        notes: workoutNotesRaw,
        exercises: new Map(),
        exerciseOrder: [],
      })
    }
    const workout = workoutMap.get(workoutKey)!

    // Keep first non-empty workout notes
    if (!workout.notes && workoutNotesRaw) workout.notes = workoutNotesRaw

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
        warnings.push(`Row ${rowNum}: weight ${converted} kg is out of range (0–1000) — set to null.`)
      }
    }

    let reps: number | null = null
    const rawReps = parseIntField(repsRaw, 'Reps', warnings, rowNum)
    if (rawReps !== undefined) {
      if (validReps(rawReps)) {
        reps = rawReps
      } else {
        warnings.push(`Row ${rowNum}: reps ${rawReps} is out of range (0–9999) — set to null.`)
      }
    }

    let distanceM: number | null = null
    const rawDist = parseFloatField(distanceRaw, 'Distance', warnings, rowNum)
    if (rawDist !== undefined && rawDist > 0) {
      distanceM = kmToM(rawDist)
    }

    let durationSecs: number | null = null
    const rawDur = parseIntField(durationRaw, 'Duration', warnings, rowNum)
    if (rawDur !== undefined) {
      if (validDuration(rawDur)) {
        durationSecs = rawDur
      } else {
        warnings.push(`Row ${rowNum}: duration ${rawDur}s is out of range — set to null.`)
      }
    }

    let rpe: number | null = null
    const rawRpe = parseFloatField(rpeRaw, 'RPE', warnings, rowNum)
    if (rawRpe !== undefined) {
      if (validRpe(rawRpe)) {
        rpe = rawRpe
      } else {
        warnings.push(`Row ${rowNum}: RPE ${rawRpe} is out of range (1–10) — set to null.`)
      }
    }

    const set: ImportedSet = {
      order: setOrder,
      weightKg,
      reps,
      durationSecs,
      distanceM,
      rpe,
      notes: notesRaw || null,
      setType: parseSetType(setTypeRaw),
    }
    exercise.sets.push(set)
  }

  const workouts: ImportedWorkout[] = []
  for (const [, wk] of workoutMap) {
    const exerciseNames = wk.exerciseOrder
    const exercises: ImportedExercise[] = wk.exerciseOrder.map(name => wk.exercises.get(name)!)

    const dateStr = wk.date.toISOString().slice(0, 10)
    const setCount = exercises.reduce((n, e) => n + e.sets.length, 0)
    const sourceId = workoutSourceId({ date: dateStr, name: wk.name, exerciseNames, setCount })

    workouts.push({
      sourceId,
      title: wk.name,
      startedAt: wk.date,
      endedAt: null,
      durationSecs: null,
      notes: wk.notes || null,
      exercises,
    })
  }

  // Sort workouts chronologically (oldest first)
  workouts.sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())

  return { workouts, warnings, errors }
}
