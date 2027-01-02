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
import { workoutSourceId, workoutContentHash } from './fingerprint'

const REQUIRED_HEADERS = [
  'Date',
  'Workout Name',
  'Exercise Name',
  'Set Order',
  'Weight',
  'Reps',
] as const

/**
 * Interpret a local datetime string (YYYY-MM-DD HH:MM:SS) as being in the
 * given IANA timezone, and return the equivalent UTC Date.
 *
 * DST boundary limitation: for ambiguous or non-existent wall-clock times
 * (e.g. clocks spring forward), the result may be off by the DST offset.
 */
function parseInTimezone(localDatetime: string, timezone: string): Date {
  const iso = localDatetime.replace(' ', 'T')
  // Treat the local time string as UTC first (wrong timezone, same wall clock)
  const refUtc = new Date(iso + 'Z')
  if (isNaN(refUtc.getTime())) return new Date(NaN)

  try {
    // Find what the target timezone displays for this UTC instant
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hour12: false,
    })
    // en-CA format: "YYYY-MM-DD, HH:MM:SS"
    const formatted = formatter.format(refUtc)
    const tzLocalAsUtc = new Date(formatted.replace(', ', 'T') + 'Z')
    if (isNaN(tzLocalAsUtc.getTime())) return new Date(NaN)

    // offsetMs = how far the target timezone is ahead of UTC at this instant
    const offsetMs = refUtc.getTime() - tzLocalAsUtc.getTime()
    // Add the offset to shift from "local-treated-as-UTC" to true UTC
    return new Date(refUtc.getTime() + offsetMs)
  } catch {
    // Invalid timezone string — fall back to treating as UTC
    return refUtc
  }
}

function parseStrongDate(raw: string, timezone: string): Date | null {
  if (!raw) return null
  const trimmed = raw.trim()
  // "YYYY-MM-DD HH:MM:SS"
  const m = /^(\d{4}-\d{2}-\d{2})(?:\s+(\d{2}:\d{2}:\d{2}))?/.exec(trimmed)
  if (!m) return null
  const localStr = m[1] + ' ' + (m[2] ?? '00:00:00')
  const d = parseInTimezone(localStr, timezone)
  return isNaN(d.getTime()) ? null : d
}

/** Extract the raw datetime string exactly as it appears in the CSV (for grouping). */
function extractRawDatetime(raw: string): string {
  const m = /^(\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2}:\d{2})?)/.exec(raw.trim())
  return m ? m[1] : raw.trim()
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

    const startedAt = parseStrongDate(rawDate, options.timezone)
    if (!startedAt) {
      warnings.push(`Row ${rowNum}: unrecognized date "${rawDate}" — row skipped.`)
      continue
    }
    if (!exerciseName) {
      warnings.push(`Row ${rowNum}: missing exercise name — row skipped.`)
      continue
    }

    // Group by the exact source datetime string + workout name so two sessions at
    // 08:00 and 12:00 on the same day are treated as distinct workouts.
    const rawDatetime = extractRawDatetime(rawDate)
    const workoutKey = `${rawDatetime}|${workoutName}`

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
    const weights = exercises.flatMap(e => e.sets.map(s => s.weightKg))
    const reps    = exercises.flatMap(e => e.sets.map(s => s.reps))
    const sourceId    = workoutSourceId({ date: dateStr, name: wk.name, exerciseNames, setCount })
    const contentHash = workoutContentHash({ date: dateStr, name: wk.name, exerciseNames, setCount, weights, reps })

    workouts.push({
      sourceId,
      contentHash,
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
