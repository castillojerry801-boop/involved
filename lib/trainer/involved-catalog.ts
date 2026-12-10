/**
 * Trainer-facing view of the shared Involved Programs catalog.
 *
 * The authoritative definitions live in lib/training/starter-programs.ts —
 * the same source the user-facing Training screen reads. This module re-exports
 * catalog metadata for client pages and provides a server-side conversion
 * helper that maps the StarterProgram format into the shape accepted by
 * prisma.program.create.
 *
 * Data model differences handled here:
 *   StarterProgram   → { schedule: [{weekday, workout: {name, focus, exercises}}] }
 *   Prisma Program   → { days: [{name, sortOrder, weekday, exercises: [...sets]}] }
 *
 * weekProgressions (multi-week overrides) are preserved on ProgramExercise
 * as a JSON column so the client's program already has progression targets.
 */

import { starterPrograms, getStarterProgram } from '@/lib/training/starter-programs'

// ─── Re-export ────────────────────────────────────────────────────────────────

export { starterPrograms as INVOLVED_CATALOG }

// ─── Summary type (safe for client pages — no exercise resolution) ────────────

export interface CatalogSummary {
  slug:            string
  name:            string
  summary:         string
  description:     string
  category:        string
  durationWeeks?:  number
  sessionsPerWeek: number
}

export function getCatalogSummaries(): CatalogSummary[] {
  return starterPrograms.map(p => ({
    slug:            p.slug,
    name:            p.name,
    summary:         p.summary,
    description:     typeof p.description === 'string'
      ? p.description
      : (p.description as string[]).join('\n\n'),
    category:        p.category,
    durationWeeks:   'durationWeeks' in p ? (p.durationWeeks as number | undefined) : undefined,
    sessionsPerWeek: p.schedule.length,
  }))
}

export function getCatalogSummary(slug: string): CatalogSummary | undefined {
  return getCatalogSummaries().find(p => p.slug === slug)
}

// ─── Prisma-ready conversion (server-side only) ───────────────────────────────

/**
 * Convert a catalog program's schedule into the nested `days` input for
 * prisma.program.create. Returns null when the slug is not found.
 *
 * Call only from API routes / server components — this invokes getStarterProgram
 * which resolves exercise metadata from the local JSON catalog.
 */
export function catalogToProgramCreateDays(slug: string) {
  const program = getStarterProgram(slug)
  if (!program) return null

  // getStarterProgram returns {name, description, days: ProgramDay[], durationWeeks?}
  // ProgramDay has {key, name, focus, weekday, exercises: ProgramExercise[]}
  // ProgramExercise has {exerciseId, trackingType, notes, restSeconds, sets, weekProgressions?}
  return program.days.map((day, sortOrder) => ({
    name:      day.name,
    focus:     day.focus ?? null,
    weekday:   day.weekday,
    sortOrder,
    exercises: {
      create: day.exercises.map((ex, exOrder) => ({
        exerciseId:       ex.exerciseId,
        sortOrder:        exOrder,
        trackingType:     ex.trackingType,
        notes:            ex.notes || null,
        restSeconds:      ex.restSeconds ?? null,
        weekProgressions: ex.weekProgressions?.length
          ? (ex.weekProgressions as object[])
          : undefined,
        sets: {
          create: ex.sets.map(s => ({
            setNumber:             s.setNumber,
            setType:               (s.setType ?? 'working') as 'warmup' | 'working' | 'amrap' | 'drop' | 'failure',
            targetRepsMin:         s.targetRepsMin ?? null,
            targetRepsMax:         s.targetRepsMax ?? null,
            targetWeightKg:        s.targetWeightKg ?? null,
            targetDurationSeconds: s.targetDurationSeconds ?? null,
            targetDistanceM:       s.targetDistanceM ?? null,
            restSeconds:           s.restSeconds ?? null,
          })),
        },
      })),
    },
  }))
}

/** True if a slug exists in the shared catalog. */
export function catalogSlugExists(slug: string): boolean {
  return starterPrograms.some(p => p.slug === slug)
}
