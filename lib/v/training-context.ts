import 'server-only'
import { prisma } from '@/lib/prisma'
import { getExerciseById } from '@/lib/exercises'
import type { ExerciseMeta } from '@/lib/exercises'
import { isYmvId, parseYmvId, formatYmvId } from '@/lib/exercises/identity'
import { ymvToMeta } from '@/lib/ymove/resolver'
import { getExperienceDialogue } from './experience-dialogue'
import { jsToWeekday, WEEKDAY_SHORT } from '@/lib/training/program-scheduling'

// ─── Types ────────────────────────────────────────────────────────────────────

export type ReadinessState =
  | 'never_trained'           // no training history, no PRs
  | 'new_beginner'            // stated beginner, has recent training
  | 'detrained'               // has history/PRs but 3+ months no training
  | 'recreationally_active'   // trains but inconsistently
  | 'consistent_intermediate' // intermediate, regular recent training
  | 'advanced'                // advanced, recent training

// Activity types that count toward resistance/strength readiness.
// Walking, running, cycling, yoga, HIIT, etc. demonstrate general fitness but do NOT
// establish strength capacity or justify load recommendations.
// HIIT is intentionally excluded — Apple Watch labels any high-intensity circuit as
// "HIIT" regardless of whether it involves weights. Treating it as resistance would
// overstate strength readiness for users whose HIIT is purely cardio-based.
export const RESISTANCE_ACTIVITY_TYPES = new Set([
  'strength_training', 'functional_strength',
])

// Minimal shape needed by deriveReadinessState — satisfied by HealthActivityForV
export type ActivityForReadiness = { activityType: string; date: string }

export type CoachingPresence = 'quiet' | 'weekly_checkin' | 'active'

export interface VTrainingContext {
  profile: {
    fitnessLevel:        string | null
    goals:               Array<{ type: string; title: string; targetDate?: string }>
    bodyMetrics:         { ageYears: number | null; weightKg: number | null }
    weeklyWorkoutTarget: number | null
  }
  equipment: {
    profileName: string
    items: string[]
  } | null
  preferences: {
    favorites:     string[]
    moreOften:     string[]
    lessOften:     string[]
    dontRecommend: string[]
  }
  personalRecords: Array<{
    exerciseName: string
    exerciseId:   string
    metric:       string
    value:        number
    unit:         string
    achievedAt:   string
  }>
  recentTraining: Array<{
    date:                    string
    title:                   string
    musclesWorked:           string[]
    /** Secondary muscles recruited as non-primary movers. NOT equivalent to primary training volume. */
    secondaryMusclesInvolved: string[]
    totalSets:               number
    topSets:                 Array<{
      exerciseName: string
      exerciseId:   string
      maxWeightKg:  number
      topReps:      number | null
      setCount:     number
    }>
  }>
  plannedThisWeek?: Array<{
    title:         string
    scheduledDate: string  // e.g. 'Mon', 'Tue'
    focus?:        string
    source?:       'scheduled' | 'program_template'
  }>
  readinessState:    ReadinessState | null
  coachingPresence:  CoachingPresence
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function calcAge(dob: Date | null): number | null {
  if (!dob) return null
  const today = new Date()
  let age = today.getFullYear() - dob.getFullYear()
  const m = today.getMonth() - dob.getMonth()
  if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) age--
  return age
}

export function deriveReadinessState(
  fitnessLevel: string | null,
  recentTraining: VTrainingContext['recentTraining'],
  personalRecords: VTrainingContext['personalRecords'],
  recentHealthActivities?: ActivityForReadiness[],
): ReadinessState {
  const hasPRs = personalRecords.length > 0
  const healthActivities = recentHealthActivities ?? []

  const threeMonthsAgo = new Date()
  threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3)
  const fourWeeksAgo = new Date()
  fourWeeksAgo.setDate(fourWeeksAgo.getDate() - 28)

  // Resistance health activities (strength_training, functional_strength) — these
  // count toward strength readiness. HIIT, walking, cycling, yoga, etc. do NOT.
  const resistanceHealthActivities = healthActivities.filter(
    a => RESISTANCE_ACTIVITY_TYPES.has(a.activityType),
  )

  // All Involved sessions count as resistance-capable; health activities are split above.
  const allResistanceDates = [
    ...recentTraining.map(t => new Date(t.date)),
    ...resistanceHealthActivities.map(a => new Date(a.date)),
  ]
  const allActivityDates = [
    ...recentTraining.map(t => new Date(t.date)),
    ...healthActivities.map(a => new Date(a.date)),
  ]

  const mostRecentResistanceDate = allResistanceDates.length > 0
    ? allResistanceDates.reduce((a, b) => (a > b ? a : b))
    : null
  const mostRecentActivityDate = allActivityDates.length > 0
    ? allActivityDates.reduce((a, b) => (a > b ? a : b))
    : null

  const activeResistanceRecently = mostRecentResistanceDate != null && mostRecentResistanceDate > threeMonthsAgo
  const activeAnyRecently        = mostRecentActivityDate  != null && mostRecentActivityDate  > threeMonthsAgo
  const hasAnyActivity           = allActivityDates.length > 0

  // Consistency uses Involved sessions + resistance health activities (not cardio).
  const resistanceLast4Weeks =
    recentTraining.filter(t => new Date(t.date) > fourWeeksAgo).length +
    resistanceHealthActivities.filter(a => new Date(a.date) > fourWeeksAgo).length
  const isConsistentResistance = resistanceLast4Weeks >= 3

  // Strength history: PRs, any Involved session, or any resistance health activity.
  const hasStrengthHistory = hasPRs || recentTraining.length > 0 || allResistanceDates.length > 0

  const lvl = (fitnessLevel ?? '').toLowerCase()
  const isAdvanced     = lvl.includes('advanced') || lvl.includes('expert')
  const isIntermediate = lvl.includes('intermediate')
  const isBeginner     = lvl.includes('beginner') || lvl.includes('novice')

  if (isAdvanced) {
    if (activeResistanceRecently) return 'advanced'
    if (hasStrengthHistory)       return 'detrained'
  }
  if (isIntermediate) {
    if (!activeResistanceRecently && hasStrengthHistory) return 'detrained'
    if (isConsistentResistance)                         return 'consistent_intermediate'
    if (activeResistanceRecently || activeAnyRecently)  return 'recreationally_active'
  }
  if (isBeginner && activeAnyRecently)          return 'new_beginner'
  if (hasStrengthHistory && !activeResistanceRecently) return 'detrained'
  if (!hasAnyActivity && !hasPRs)               return 'never_trained'
  if (activeAnyRecently && isConsistentResistance) return 'consistent_intermediate'
  if (activeAnyRecently)                        return 'recreationally_active'
  return 'never_trained'
}

// ─── Builder ──────────────────────────────────────────────────────────────────

export async function buildVTrainingContext(userId: string): Promise<VTrainingContext> {
  // Monday–Sunday window for planned workouts
  const todayForWeek = new Date()
  const dow = todayForWeek.getDay() // 0=Sun
  const diffToMon = (dow === 0 ? -6 : 1 - dow)
  const weekStart = new Date(todayForWeek)
  weekStart.setDate(todayForWeek.getDate() + diffToMon)
  weekStart.setHours(0, 0, 0, 0)
  const weekEnd = new Date(weekStart)
  weekEnd.setDate(weekStart.getDate() + 6)
  weekEnd.setHours(23, 59, 59, 999)

  const [profile, goals, activeEquipment, preferences, prs, weeklyTarget, recentWorkouts, plannedWorkouts, rawHealthActivities, activeProgram] = await Promise.all([
    prisma.profile.findUnique({
      where: { id: userId },
      select: { fitnessLevel: true, dateOfBirth: true, weightKg: true, coachingPresence: true },
    }).catch(() => null),

    prisma.goal.findMany({
      where: { userId, status: 'active' },
      select: { type: true, title: true, targetDate: true },
      orderBy: { createdAt: 'desc' },
      take: 5,
    }).catch(() => []),

    prisma.equipmentProfile.findFirst({
      where: { userId, isActive: true },
      include: { items: { select: { equipment: true } } },
    }).catch(() => null),

    prisma.exercisePreference.findMany({
      where: { userId },
      select: { exerciseId: true, state: true },
    }).catch(() => []),

    prisma.personalRecord.findMany({
      where: {
        userId,
        metric: { in: ['weight', 'estimated_1rm'] },
      },
      select: { exerciseId: true, metric: true, value: true, unit: true, achievedAt: true },
      orderBy: { value: 'desc' },
      take: 20,
    }).catch(() => []),

    prisma.weeklyTarget.findFirst({
      where: { userId, targetType: 'workouts_per_week' },
      select: { targetValue: true },
    }).catch(() => null),

    // strava workouts excluded from AI context pending API terms verification
    prisma.workout.findMany({
      where: { userId, status: 'completed', source: { not: 'strava' } },
      orderBy: { completedAt: 'desc' },
      take: 10,
      include: {
        exercises: {
          include: {
            sets: {
              where: {
                OR: [
                  { completed: true },
                  { actualReps: { not: null } },
                  { actualDurationSeconds: { not: null } },
                ],
              },
              select: {
                setType:               true,
                actualWeightKg:        true,
                actualReps:            true,
                actualDurationSeconds: true,
              },
            },
          },
        },
      },
    }).catch(() => []),

    prisma.workout.findMany({
      where: {
        userId,
        status: 'planned',
        scheduledDate: { gte: weekStart, lte: weekEnd },
      },
      select: {
        title:        true,
        scheduledDate: true,
        programDay:   { select: { name: true, focus: true } },
      },
      orderBy: { scheduledDate: 'asc' },
    }).catch(() => []),

    // Health activities from Apple Health / Google Fit — used to enrich readiness state
    // by counting recent resistance-type sessions the user logged outside Involved.
    prisma.healthActivity.findMany({
      where: {
        userId,
        startedAt: { gte: new Date(Date.now() - 90 * 24 * 60 * 60 * 1000) },
      },
      select: { activityType: true, startedAt: true },
      orderBy: { startedAt: 'desc' },
      take: 90,
    }).catch(() => []),

    prisma.program.findFirst({
      where: { userId, isActive: true },
      select: {
        name: true,
        days: {
          select: { id: true, name: true, focus: true, weekday: true },
          orderBy: { sortOrder: 'asc' },
        },
      },
    }).catch(() => null),
  ])

  // Batch-prefetch ymv: exercise metadata to avoid N+1 Prisma calls in the loops below
  const allWorkoutExerciseIds = recentWorkouts.flatMap(w => w.exercises.map(e => e.exerciseId))
  const prExerciseIds = prs.map(p => p.exerciseId)
  const allIds = [...allWorkoutExerciseIds, ...prExerciseIds]
  const ymvBareIds = [...new Set(allIds.filter(isYmvId).map(id => parseYmvId(id)!))]
  const ymvRows = ymvBareIds.length > 0
    ? await prisma.ymoveExerciseCatalog.findMany({
        where: { ymoveId: { in: ymvBareIds } },
        select: { ymoveId: true, name: true, equipment: true, category: true, primaryMuscleGroup: true, thumbnailMediaId: true, hasVideo: true },
      }).catch(() => [])
    : []
  const ymvMetaMap = new Map<string, ExerciseMeta>(
    ymvRows.map(r => [formatYmvId(r.ymoveId), ymvToMeta(r)])
  )
  const getEx = (id: string): ExerciseMeta | undefined =>
    ymvMetaMap.get(id) ?? getExerciseById(id)

  // Preferences
  const favs: string[] = []
  const more: string[] = []
  const less: string[] = []
  const avoid: string[] = []
  for (const p of preferences) {
    if (p.state === 'favorite')         favs.push(p.exerciseId)
    else if (p.state === 'more_often')  more.push(p.exerciseId)
    else if (p.state === 'less_often')  less.push(p.exerciseId)
    else if (p.state === 'dont_recommend') avoid.push(p.exerciseId)
  }

  // PRs
  const personalRecords = prs.map(pr => {
    const ex = getEx(pr.exerciseId)
    return {
      exerciseName: ex?.name ?? pr.exerciseId,
      exerciseId:   pr.exerciseId,
      metric:       pr.metric,
      value:        Number(pr.value),
      unit:         pr.unit,
      achievedAt:   new Date(pr.achievedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
    }
  })

  // Recent training with actual performance
  const recentTraining = recentWorkouts.map(w => {
    const muscles = [...new Set(
      w.exercises.flatMap(we => {
        const ex = getEx(we.exerciseId)
        return ex ? [ex.target] : []
      })
    )]
    // Secondary muscles recruited as non-primary movers — NOT training volume.
    // Deduplicated and filtered to exclude muscles already listed as primary.
    const primarySet = new Set(muscles)
    const secondaryMusclesInvolved = [...new Set(
      w.exercises.flatMap(we => {
        const ex = getEx(we.exerciseId)
        return ex ? (ex.secondaryMuscles ?? []) : []
      })
    )].filter(m => m && !primarySet.has(m))
    const totalSets = w.exercises.reduce((n, we) => n + we.sets.length, 0)

    // Top sets per exercise: working sets with weight data, highest weight first
    const topSets = w.exercises
      .map(we => {
        const ex = getEx(we.exerciseId)
        const workingSets = we.sets.filter(
          s => s.setType === 'working' && s.actualWeightKg != null && Number(s.actualWeightKg) > 0
        )
        if (workingSets.length === 0) return null
        const topSet = workingSets.reduce((best, s) =>
          Number(s.actualWeightKg) > Number(best.actualWeightKg) ? s : best
        )
        return {
          exerciseName: ex?.name ?? we.exerciseId,
          exerciseId:   we.exerciseId,
          maxWeightKg:  Number(topSet.actualWeightKg),
          topReps:      topSet.actualReps ?? null,
          setCount:     workingSets.length,
        }
      })
      .filter((s): s is NonNullable<typeof s> => s !== null)
      .sort((a, b) => b.maxWeightKg - a.maxWeightKg)
      .slice(0, 4)

    return {
      date:                     (w.completedAt ?? w.startedAt ?? w.createdAt).toISOString().slice(0, 10),
      title:                    w.title,
      musclesWorked:            muscles,
      secondaryMusclesInvolved,
      totalSets,
      topSets,
    }
  })

  const scheduledFromWorkouts = plannedWorkouts.map(w => ({
    title:         w.programDay?.name ?? w.title,
    scheduledDate: w.scheduledDate ? WEEKDAY_SHORT[jsToWeekday(new Date(w.scheduledDate).getDay())] : 'TBD',
    focus:         w.programDay?.focus ?? undefined,
    source:        'scheduled' as const,
  }))

  // Fallback: program saves ProgramDay.weekday but does NOT pre-create Workout records.
  // When no status='planned' Workout rows exist for this week, synthesize the schedule
  // from the active program's weekday assignments.
  const REST_DAY_PATTERN = /\b(rest|recovery|off(\s+day)?|deload)\b/i
  const todayDow = jsToWeekday(new Date().getDay())

  // ProgramDay IDs that already have a completed workout this week.
  // Prevents recurring template days from re-appearing as upcoming immediately after
  // the user finishes them — especially visible on Sunday (dow=0) where weekday >= 0
  // matches every template day, including the one just completed.
  const completedProgramDayIdsThisWeek = new Set<string>(
    recentWorkouts
      .filter(w => w.programDayId != null && w.completedAt != null && w.completedAt >= weekStart)
      .map(w => w.programDayId!)
  )

  const programTemplateDays = (activeProgram?.days ?? [])
    .filter((d): d is typeof d & { weekday: number } => d.weekday != null)
    .filter(d => !REST_DAY_PATTERN.test(d.name))
    .filter(d => !completedProgramDayIdsThisWeek.has(d.id))
  const upcomingTemplateDays = programTemplateDays.filter(d => d.weekday >= todayDow)
  const templateDays = upcomingTemplateDays.length > 0 ? upcomingTemplateDays : programTemplateDays

  const plannedThisWeek = scheduledFromWorkouts.length > 0
    ? scheduledFromWorkouts
    : templateDays.map(d => ({
        title:         d.name,
        scheduledDate: WEEKDAY_SHORT[d.weekday],
        focus:         d.focus ?? undefined,
        source:        'program_template' as const,
      }))

  const ctx: Omit<VTrainingContext, 'readinessState'> & { readinessState: ReadinessState | null } = {
    profile: {
      fitnessLevel:        profile?.fitnessLevel ?? null,
      goals:               goals.map(g => ({
        type:       g.type,
        title:      g.title,
        targetDate: g.targetDate
          ? new Date(g.targetDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
          : undefined,
      })),
      bodyMetrics: {
        ageYears: calcAge(profile?.dateOfBirth ?? null),
        weightKg: profile?.weightKg != null ? Number(profile.weightKg) : null,
      },
      weeklyWorkoutTarget: weeklyTarget?.targetValue ?? null,
    },
    equipment: activeEquipment
      ? { profileName: activeEquipment.name, items: activeEquipment.items.map(i => i.equipment) }
      : null,
    preferences: {
      favorites:     favs.slice(0, 20),
      moreOften:     more.slice(0, 20),
      lessOften:     less.slice(0, 20),
      dontRecommend: avoid.slice(0, 20),
    },
    personalRecords,
    recentTraining,
    plannedThisWeek,
    readinessState:   null,
    coachingPresence: (profile?.coachingPresence as CoachingPresence | undefined) ?? 'weekly_checkin',
  }

  // Map Prisma DateTime objects to the string-date format expected by deriveReadinessState
  const activitiesForReadiness: ActivityForReadiness[] = rawHealthActivities.map(a => ({
    activityType: a.activityType as string,
    date: a.startedAt.toISOString().slice(0, 10),
  }))

  ctx.readinessState = deriveReadinessState(
    ctx.profile.fitnessLevel,
    ctx.recentTraining,
    ctx.personalRecords,
    activitiesForReadiness,
  )

  return ctx as VTrainingContext
}

// ─── Load anchor helpers ──────────────────────────────────────────────────────

export function isPowerliftingMovement(name: string): boolean {
  const n = name.toLowerCase()
  return /\bsquat\b/.test(n) || /bench\s*press/.test(n) || /\bdeadlift\b/.test(n)
}

const ANCHOR_PCTS = [50, 60, 65, 70, 72.5, 75, 77.5, 80, 82.5, 85, 87.5, 90, 92.5, 95]

export function buildLoadAnchors(
  prs: Array<{ exerciseName: string; metric: string; value: number; unit: string }>
): string[] {
  const lines: string[] = []
  // Use estimated_1rm if available; if only weight is available, do NOT extrapolate
  const seen = new Set<string>()
  for (const pr of prs) {
    if (!isPowerliftingMovement(pr.exerciseName)) continue
    if (pr.metric !== 'estimated_1rm') continue
    if (seen.has(pr.exerciseName)) continue
    seen.add(pr.exerciseName)

    const oneRmKg = pr.unit === 'lb' ? pr.value / 2.20462 : pr.value
    const oneRmLb = pr.unit === 'lb' ? pr.value : pr.value * 2.20462

    const pctPairs = ANCHOR_PCTS.map(pct => {
      const lbs = Math.round(oneRmLb * pct / 100)
      const kg  = Math.round(oneRmKg * pct / 100 * 10) / 10
      return `${pct}% = ${lbs} lb / ${kg} kg`
    })

    const approxLb = Math.round(oneRmLb)
    const approxKg = Math.round(oneRmKg * 10) / 10
    lines.push(`  ${pr.exerciseName} (1RM ~${approxLb} lb / ${approxKg} kg):`)
    // Two rows of 7
    lines.push(`    ${pctPairs.slice(0, 7).join(' | ')}`)
    lines.push(`    ${pctPairs.slice(7).join(' | ')}`)
  }
  return lines
}

// ─── Formatter ────────────────────────────────────────────────────────────────

const READINESS_GUIDANCE: Record<ReadinessState, string> = {
  never_trained:
    'READINESS: Never trained. Start from zero. Build the habit and movement quality before load. Do not assume any exercise proficiency.',
  new_beginner:
    'READINESS: New beginner — actively training but very early. Prioritize technique and consistency. Linear progression on basic patterns only. No failure training, no advanced techniques.',
  detrained:
    'READINESS: Detrained — has a training history but has not been active recently (3+ months gap). DO NOT program at their former level. Start 20–30% below expected capacity. The first 2–3 weeks should re-establish movement quality and work tolerance. They will progress quickly but must earn it back.',
  recreationally_active:
    'READINESS: Recreationally active — trains but inconsistently. Has a foundation but not a reliable base. Use moderate volume with simple progressions. Do not assume they will execute a complex periodization plan.',
  consistent_intermediate:
    'READINESS: Consistent intermediate — training regularly. Can handle structured periodization, deliberate progression, and moderate complexity. Use this context to drive appropriate volume and intensity.',
  advanced:
    'READINESS: Advanced — experienced, training regularly. Programming should reflect actual needs: weakness points, sport specificity, periodization. Complexity must earn its place — advanced does not mean "more exercises."',
}

const COACHING_PRESENCE_GUIDANCE: Record<string, string> = {
  quiet:
    'COACHING PRESENCE: Quiet. Deliver the program and key progression notes concisely. Keep coaching commentary to a minimum. The user does not want elaboration.',
  weekly_checkin:
    'COACHING PRESENCE: Weekly check-in (default). Explain the program clearly, state how progression works, and be available for weekly adaptation requests. No need to over-explain every decision.',
  active:
    'COACHING PRESENCE: Active coaching. Be coaching-forward: explain the "why" behind structural choices, offer technique cues for main lifts, note what to watch for each week. Proactively surface readiness and adaptation considerations.',
}

export function trainingContextToPrompt(ctx: VTrainingContext): string {
  const lines: string[] = []

  lines.push(`FITNESS LEVEL: ${ctx.profile.fitnessLevel ?? 'not specified'}`)
  lines.push(getExperienceDialogue(ctx.profile.fitnessLevel))

  if (ctx.readinessState) {
    lines.push(READINESS_GUIDANCE[ctx.readinessState])
  } else {
    lines.push('TRAINING READINESS: unknown — V MUST ask training history before generating a program of significant length.')
  }

  lines.push(COACHING_PRESENCE_GUIDANCE[ctx.coachingPresence] ?? COACHING_PRESENCE_GUIDANCE['weekly_checkin'])

  // Session depth guidance based on experience
  const lvl = (ctx.profile.fitnessLevel ?? '').toLowerCase()
  if (lvl.includes('beginner') || lvl.includes('novice')) {
    lines.push('SESSION DEPTH GUIDANCE: Beginner — 3–5 exercises per session is complete and appropriate. Do NOT pad with accessories. Linear progression on all movements. No failure training, no supersets, no advanced techniques.')
  } else if (lvl.includes('intermediate')) {
    lines.push('SESSION DEPTH GUIDANCE: Intermediate — 4–7 exercises depending on session type. Primary compound + targeted accessories. May use alternating pairs or accessory supersets. 1–3 RIR on compounds, 0–1 RIR allowed on isolations.')
  } else if (lvl.includes('advanced') || lvl.includes('expert')) {
    lines.push('SESSION DEPTH GUIDANCE: Advanced — 5–9 exercises where session type and recovery support it. Greater specialization: multiple angles, weak-point work, loaded carries, sport-specific. Each additional exercise must have a stated purpose.')
  }

  // Body metrics
  const { ageYears, weightKg } = ctx.profile.bodyMetrics
  if (ageYears != null || weightKg != null) {
    const parts: string[] = []
    if (ageYears != null) parts.push(`Age: ${ageYears}`)
    if (weightKg != null) {
      const lbs = Math.round(weightKg * 2.20462)
      parts.push(`Body weight: ${lbs} lb (${weightKg} kg)`)
    }
    lines.push(`BODY METRICS: ${parts.join(' | ')}`)
  }

  // Weekly target
  if (ctx.profile.weeklyWorkoutTarget != null) {
    lines.push(`WEEKLY WORKOUT TARGET: ${ctx.profile.weeklyWorkoutTarget} days/week`)
  }

  // Goals
  if (ctx.profile.goals.length > 0) {
    lines.push('GOALS:')
    ctx.profile.goals.forEach(g => {
      const date = g.targetDate ? ` (target: ${g.targetDate})` : ''
      lines.push(`  • [${g.type}] ${g.title}${date}`)
    })
  } else {
    lines.push('GOALS: None set.')
  }

  // Equipment
  if (ctx.equipment) {
    lines.push(`EQUIPMENT PROFILE: ${ctx.equipment.profileName} — ${ctx.equipment.items.join(', ') || 'none listed'}`)
    lines.push('IMPORTANT: Only use exercises compatible with this equipment. Use search_exercises with these equipment values.')
  } else {
    lines.push('EQUIPMENT: No active equipment profile — assume full gym access.')
  }

  // Preferences
  if (ctx.preferences.favorites.length > 0) {
    lines.push(`FAVORITE EXERCISES (prefer these): ${ctx.preferences.favorites.join(', ')}`)
  }
  if (ctx.preferences.moreOften.length > 0) {
    lines.push(`MORE OFTEN (include when relevant): ${ctx.preferences.moreOften.join(', ')}`)
  }
  if (ctx.preferences.lessOften.length > 0) {
    lines.push(`LESS OFTEN (avoid unless needed): ${ctx.preferences.lessOften.join(', ')}`)
  }
  if (ctx.preferences.dontRecommend.length > 0) {
    lines.push(`DO NOT USE (user excluded): ${ctx.preferences.dontRecommend.join(', ')}`)
  }

  // PRs — load calibration reference
  if (ctx.personalRecords.length > 0) {
    lines.push('PERSONAL RECORDS (use for load calibration):')
    ctx.personalRecords.forEach(pr => {
      const metricLabel = pr.metric === 'estimated_1rm' ? 'est. 1RM' : 'max weight'
      lines.push(`  ${pr.exerciseName}: ${metricLabel} ${pr.value} ${pr.unit} (${pr.achievedAt})`)
    })

    // Load anchors — compute percentage landmarks for powerlifting movements
    const anchors = buildLoadAnchors(ctx.personalRecords)
    if (anchors.length > 0) {
      lines.push('LOAD ANCHORS — USE THESE for percentage-based prescription:')
      anchors.forEach(a => lines.push(a))
    }
  }

  // Recent training with actual performance
  if (ctx.recentTraining.length > 0) {
    lines.push('RECENT TRAINING (last 10 sessions):')
    ctx.recentTraining.forEach(t => {
      const muscles = t.musclesWorked.join(', ') || 'unknown'
      const secondary = t.secondaryMusclesInvolved.length > 0
        ? ` | secondary involvement: ${t.secondaryMusclesInvolved.join(', ')}`
        : ''
      lines.push(`  ${t.date} — ${t.title} — primary: ${muscles}${secondary} — ${t.totalSets} sets`)
      if (t.topSets.length > 0) {
        t.topSets.forEach(s => {
          const repsStr = s.topReps != null ? ` × ${s.topReps} reps` : ''
          lines.push(`    ${s.exerciseName}: ${s.setCount} sets @ ${s.maxWeightKg} kg${repsStr}`)
        })
      } else if (t.totalSets > 0) {
        lines.push(`    (${t.totalSets} sets performed — no barbell/dumbbell weight recorded; likely bodyweight or cardio)`)
      } else {
        lines.push(`    (no sets individually tracked in-app — per-set logging was not used for this session)`)
      }
    })
  } else {
    lines.push('RECENT TRAINING: No recent sessions.')
  }

  // Planned workouts this week
  if (ctx.plannedThisWeek && ctx.plannedThisWeek.length > 0) {
    const isTemplate = ctx.plannedThisWeek.some(w => w.source === 'program_template')
    if (isTemplate) {
      lines.push('PROGRAM SCHEDULE (template — recurring days, not confirmed individual sessions):')
      lines.push('  NOTE: These repeat each week. A session only becomes confirmed when the user starts it in the app.')
    } else {
      lines.push('PLANNED THIS WEEK (scheduled, not yet completed):')
    }
    ctx.plannedThisWeek.forEach(w => {
      const focus = w.focus ? ` — ${w.focus}` : ''
      lines.push(`  ${w.scheduledDate}: ${w.title}${focus}`)
    })
  }

  return lines.join('\n')
}
