/**
 * POST /api/training/import/parse
 *
 * Accepts a multipart/form-data upload with:
 *   file        — CSV file (required)
 *   format      — "hevy" | "strong" | "fitnotes" (required)
 *   weightUnit  — "kg" | "lbs" (required; Hevy/Strong only, ignored by FitNotes)
 *   timezone    — IANA timezone string (default "UTC")
 *
 * Returns a parse preview (workout count, warnings, errors, sample workouts).
 * No database writes are performed.
 * Raw file content is never logged.
 */

import 'server-only'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import type { ImporterFormat, ParseOptions } from '@/lib/importers/types'
import { parse as parseHevy }     from '@/lib/importers/hevy'
import { parse as parseStrong }   from '@/lib/importers/strong'
import { parse as parseFitnotes } from '@/lib/importers/fitnotes'

const MAX_BYTES = 10 * 1024 * 1024  // 10 MB
const MAX_WORKOUTS = 5_000
const VALID_FORMATS = new Set<string>(['hevy', 'strong', 'fitnotes'])
const VALID_WEIGHT_UNITS = new Set<string>(['kg', 'lbs'])

function isValidTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz })
    return true
  } catch {
    return false
  }
}

function hasBinaryContent(text: string): boolean {
  // Check the first 4 KB for null bytes (binary files) or too many replacement chars
  const sample = text.slice(0, 4096)
  if (sample.includes('\0')) return true
  const replacementCount = (sample.match(/�/g) ?? []).length
  return replacementCount > 10
}

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  let formData: FormData
  try {
    formData = await req.formData()
  } catch {
    return Response.json({ error: 'Request must be multipart/form-data.' }, { status: 400 })
  }

  const fileEntry = formData.get('file')
  if (!(fileEntry instanceof File)) {
    return Response.json({ error: 'Missing required field: file.' }, { status: 400 })
  }
  if (fileEntry.size > MAX_BYTES) {
    return Response.json({ error: 'File exceeds the 10 MB limit.' }, { status: 413 })
  }

  const format = (formData.get('format') ?? '') as string
  if (!VALID_FORMATS.has(format)) {
    return Response.json({ error: 'format must be one of: hevy, strong, fitnotes.' }, { status: 400 })
  }

  const rawUnit = (formData.get('weightUnit') ?? '') as string
  if (!VALID_WEIGHT_UNITS.has(rawUnit)) {
    return Response.json({ error: 'weightUnit must be "kg" or "lbs".' }, { status: 400 })
  }
  const weightUnit = rawUnit as 'kg' | 'lbs'

  const rawTimezone = (formData.get('timezone') ?? 'UTC') as string
  if (!isValidTimezone(rawTimezone)) {
    return Response.json({ error: `Invalid timezone: "${rawTimezone}".` }, { status: 400 })
  }
  const timezone = rawTimezone

  let csvText: string
  try {
    csvText = await fileEntry.text()
  } catch {
    return Response.json({ error: 'Could not read file contents.' }, { status: 400 })
  }

  if (hasBinaryContent(csvText)) {
    return Response.json({ error: 'File does not appear to be a text CSV. Please export a CSV file from your app and try again.' }, { status: 422 })
  }

  const options: ParseOptions = { weightUnit, timezone }

  let result
  try {
    switch (format as ImporterFormat) {
      case 'hevy':     result = parseHevy(csvText, options);     break
      case 'strong':   result = parseStrong(csvText, options);   break
      case 'fitnotes': result = parseFitnotes(csvText, options); break
    }
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : 'Parse failed.' }, { status: 422 })
  }

  const { workouts, warnings, errors } = result!

  if (workouts.length > MAX_WORKOUTS) {
    return Response.json({
      error: `File contains ${workouts.length.toLocaleString()} workouts, which exceeds the ${MAX_WORKOUTS.toLocaleString()} workout limit. Split your export into smaller files and import them separately.`,
    }, { status: 422 })
  }

  // Return first 3 workouts as a preview sample
  const sample = workouts.slice(0, 3).map(w => ({
    title:       w.title,
    startedAt:   w.startedAt.toISOString(),
    exercises:   w.exercises.length,
    sets:        w.exercises.reduce((n, ex) => n + ex.sets.length, 0),
    sourceId:    w.sourceId,
  }))

  // Collect unique exercise names for the next step (resolve-exercises)
  const exerciseNames = [...new Set(
    workouts.flatMap(w => w.exercises.map(ex => ex.sourceName))
  )]

  return Response.json({
    format,
    workoutCount:  workouts.length,
    exerciseNames,
    warnings:      warnings.slice(0, 50),
    errors,
    sample,
    // Workouts array is intentionally NOT returned here — it could be very large.
    // The client sends the parsed workouts back in the batch call.
  })
}
