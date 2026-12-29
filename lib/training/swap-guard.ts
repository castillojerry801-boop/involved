import type { Prisma } from '@prisma/client'

// A swap must never change the exercise attached to an actual performance,
// including a partially recorded set or a PR. Target-only sets are safe.
export const recordedSetWhere: Prisma.WorkoutSetWhereInput = {
  OR: [
    { completed: true }, { completedAt: { not: null } },
    { actualReps: { not: null } }, { actualWeightKg: { not: null } },
    { actualDurationSeconds: { not: null } }, { actualDistanceM: { not: null } },
    { rpe: { not: null } }, { rir: { not: null } }, { personalRecord: { isNot: null } },
  ],
}
