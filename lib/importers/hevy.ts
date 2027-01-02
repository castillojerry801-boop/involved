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
import { workoutSourceId, workoutContentHash } from './fingerprint'
import { parseExportDate } from './export-date'

const REQUIRED_HEADERS = [
  'Workout Date',
  'Workout Name',
  'Exercise Name',
  'Set Order',
  'Weight',
  'Reps',
  'Set Type',
] as const

function parseSetType(raw: string): ImportedSetType {
  switch (raw.trim().toLowerCase()) {
    case 'warmup':
    case 'warm up':    return 'warmup'
    case 'dropset':
    case 'drop':
    case 'drop set':   return 'drop'
    case 'failure':    return 'failure'
    default:           return 'working'
  }
}

export function parse(csvText: string, options: ParseOptions): ParseResult {
  const warnings: string[] = []
  const errors: string[] = []

  let rows: Record<string, string>[]
  try {
    const result = parseCsv(csvText, MAX_ROWS)
    rows = result.rows
    warnings.push(...result.warnings)
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err))
    return { workouts: [], warnings, errors }
  }

  // Also recognize the snake_case export with explicit metric units.
  const modern = !!rows[0] && ['title', 'start_time', 'exercise_title', 'set_index', 'set_type', 'weight_kg', 'reps'].every(k => k in rows[0])
  if (modern) {
    rows = rows.map(r => ({
      'Workout Date': r.start_time, 'Workout Name': r.title, 'Exercise Name': r.exercise_title,
      'Set Order': r.set_index, Weight: r.weight_kg, Reps: r.reps, 'Set Type': r.set_type,
      Distance: r.distance_km ?? '', Duration: r.duration_seconds ?? '', Notes: r.exercise_notes ?? '',
      'Workout Notes': r.description ?? '', RPE: r.rpe ?? '', End: r.end_time ?? '',
    }))
    warnings.push('This export labels weights in kilograms and distance in kilometers; those units were used.')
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

  // Group rows into workouts (by raw source timestamp + workout name)
  const workoutMap = new Map<string, {
    date: Date
    end: Date | null
    rawSourceTimestamp: string  // exact CSV string for stable fingerprinting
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

    const date = parseExportDate(rawDate, options.timezone)
    if (!date) {
      warnings.push(`Row ${rowNum}: unrecognized date "${rawDate}" — row skipped.`)
      continue
    }
    if (!exerciseName) {
      warnings.push(`Row ${rowNum}: missing exercise name — row skipped.`)
      continue
    }

    // Use the raw CSV timestamp string as the grouping key so two sessions
    // on the same day (e.g. "Jan 1 2025 08:30 AM" vs "Jan 1 2025 06:00 PM")
    // produce distinct workout entries.
    const rawTs = rawDate.trim()
    const workoutKey = `${rawTs}|${workoutName}`

    if (!workoutMap.has(workoutKey)) {
      workoutMap.set(workoutKey, {
        date,
        end: row.End ? parseExportDate(row.End, options.timezone) : null,
        rawSourceTimestamp: rawTs,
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
      const converted = !modern && options.weightUnit === 'lbs' ? lbsToKg(rawWeight) : rawWeight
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
    const exercises: ImportedExercise[] = wk.exerciseOrder.map(name => wk.exercises.get(name)!)

    const sourceId    = workoutSourceId({ source: 'hevy', rawSourceTimestamp: wk.rawSourceTimestamp, name: wk.name })
    const contentHash = workoutContentHash({ rawSourceTimestamp: wk.rawSourceTimestamp, name: wk.name, exercises })

    workouts.push({
      sourceId,
      contentHash,
      rawSourceTimestamp: wk.rawSourceTimestamp,
      title: wk.name,
      startedAt: wk.date,
      endedAt: wk.end && wk.end >= wk.date ? wk.end : null,
      durationSecs: wk.end && wk.end >= wk.date ? Math.min(86400, Math.round((wk.end.getTime() - wk.date.getTime()) / 1000)) : null,
      notes: wk.notes || null,
      exercises,
    })
  }

  // Sort workouts chronologically (oldest first)
  workouts.sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())

  return { workouts, warnings, errors }
}
