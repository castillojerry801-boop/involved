import { z } from 'zod'

export const programDurationWeeksSchema = z.number().int().min(1).max(52)

export const programWeekProgressionsSchema = z.array(z.object({
  week: programDurationWeeksSchema,
  sets: z.number().int().min(1).max(100).optional(),
  repsMin: z.number().int().nonnegative().optional(),
  repsMax: z.number().int().nonnegative().optional(),
  targetRir: z.number().nonnegative().optional(),
  load: z.number().nonnegative().optional(),
  durationSeconds: z.number().int().positive().max(86400).optional(),
  distance: z.number().positive().optional(),
  targetRpe: z.number().min(0).max(10).optional(),
  deload: z.boolean().optional(),
  taper: z.boolean().optional(),
})).max(52).refine(weeks => new Set(weeks.map(week => week.week)).size === weeks.length)

export function validProgramWeeks(
  duration: number | null | undefined,
  exercises: { weekProgressions?: unknown }[],
): boolean {
  if (duration != null && !programDurationWeeksSchema.safeParse(duration).success) return false
  return exercises.every(exercise => {
    if (exercise.weekProgressions == null) return true
    const result = programWeekProgressionsSchema.safeParse(exercise.weekProgressions)
    return result.success && result.data.every(target => target.week <= (duration ?? 1))
  })
}
