import 'server-only'
import { searchExercises, getExerciseById, classifyExercise } from '@/lib/exercises'
import type { Exercise, ExerciseMeta, MovementPattern, MovementFamily, ExerciseRole, Laterality, ClassificationConfidence, ExerciseClassification } from '@/lib/exercises'
import type { PrismaClient } from '@prisma/client'
import { isYmvId, parseYmvId, formatYmvId } from '@/lib/exercises/identity'
import { getAthleticExercise, searchAthleticExercises } from '@/lib/exercises/athletic'
import { athleticProfile } from '@/lib/training/athletic-classification'
import { gymEquipmentKey } from '@/lib/training/gym-equipment'
import { classifyYmoveExercise } from '@/lib/ymove/classify'
import type { MovementClass, MovementSubclass } from '@/lib/ymove/hierarchy-scorer'
import { normalizeYmoveEquipment, inferCardioSubtype } from '@/lib/ymove/hierarchy-scorer'

// Compact exercise summary sent to V — structured metadata only, never GIF URLs.
export interface ExerciseSummary {
  id: string
  name: string
  bodyPart: string
  equipment: string
  target: string
  secondaryMuscles: string[]
  // Involved classification layer — derived from name + metadata, NOT raw ExerciseDB fields
  movementPattern: MovementPattern
  secondaryMovementPatterns: MovementPattern[]
  movementFamily: MovementFamily
  exerciseRole: ExerciseRole
  laterality: Laterality
  classificationConfidence: ClassificationConfidence
}

function toSummary(e: Exercise): ExerciseSummary {
  const c = classifyExercise(e)
  return {
    id: e.id,
    name: e.name,
    bodyPart: e.bodyPart,
    equipment: e.equipment,
    target: e.target,
    secondaryMuscles: e.secondaryMuscles,
    movementPattern: c.primaryMovementPattern,
    secondaryMovementPatterns: c.secondaryMovementPatterns,
    movementFamily: c.movementFamily,
    exerciseRole: c.exerciseRole,
    laterality: c.laterality,
    classificationConfidence: c.classificationConfidence,
  }
}

export interface ExerciseSearchParams {
  query?: string
  bodyPart?: string
  equipment?: string
  muscle?: string
  movementPattern?: string
  limit?: number
}

// Role priority for search ranking: compounds surface before accessories/isolations.
// This prevents dataset-order bias (ExerciseDB IDs 0001-0200 are mostly barbell) from
// making barbell the default equipment when V searches without an equipment filter.
const ROLE_PRIORITY: Record<string, number> = {
  primary_compound:   0,
  secondary_compound: 1,
  accessory:          2,
  power:              3,
  isolation:          4,
  conditioning:       5,
  mobility:           6,
  unknown:            7,
}

export function executeExerciseSearch(params: ExerciseSearchParams): ExerciseSummary[] {
  const { query = '', bodyPart = 'all', equipment, muscle, movementPattern, limit = 15 } = params

  // Get a broad result set first (up to 300 so downstream filters have room)
  let results = searchExercises(query, bodyPart, 300)

  if (equipment) {
    const eq = equipment.toLowerCase()
    results = results.filter(e => e.equipment.toLowerCase().includes(eq))
  }
  if (muscle) {
    const m = muscle.toLowerCase()
    results = results.filter(
      e => e.target.toLowerCase().includes(m) || e.secondaryMuscles.some(s => s.toLowerCase().includes(m))
    )
  }
  if (movementPattern) {
    results = results.filter(e => classifyExercise(e).primaryMovementPattern === movementPattern)
  }

  // Rank by exerciseRole so primary/secondary compounds appear before accessories
  // and isolations, regardless of the underlying dataset order. Within the same role,
  // preserve the original order (which text-match relevance already implies).
  results.sort((a, b) => {
    const ra = ROLE_PRIORITY[classifyExercise(a).exerciseRole] ?? 7
    const rb = ROLE_PRIORITY[classifyExercise(b).exerciseRole] ?? 7
    return ra - rb
  })

  return results.slice(0, limit).map(toSummary)
}

// Validate that an exercise ID exists in our library (ExerciseDB only).
export function validateExerciseId(id: string): Exercise | null {
  return getExerciseById(id) ?? null
}

// ── YMove bridge helpers ──────────────────────────────────────────────────────

function muscleGroupToBodyPart(muscleGroup: string | null): string {
  if (!muscleGroup) return 'unknown'
  const m = muscleGroup.toLowerCase()
  if (/chest|pec/.test(m))                           return 'chest'
  if (/back|lat|rhomboid|trap|erector/.test(m))      return 'back'
  if (/shoulder|delt/.test(m))                       return 'shoulders'
  if (/bicep/.test(m))                               return 'upper arms'
  if (/tricep/.test(m))                              return 'upper arms'
  if (/forearm|wrist|lower arm/.test(m))             return 'lower arms'
  if (/quad|hamstring|glute|hip/.test(m))            return 'upper legs'
  if (/calf|gastrocnemius|soleus/.test(m))           return 'lower legs'
  if (/core|abs|abdominal|oblique/.test(m))          return 'waist'
  if (/neck/.test(m))                                return 'neck'
  if (/leg/.test(m))                                 return 'upper legs'
  return 'unknown'
}

function ymoveClassToMovementPattern(
  cls: MovementClass,
  sub: MovementSubclass,
  name: string,
): { primary: MovementPattern; secondary: MovementPattern[] } {
  const n = name.toLowerCase()
  switch (cls) {
    case 'lower_push':
      if (sub === 'calf_raise' || /calf raise|calf press/.test(n))
        return { primary: 'calf', secondary: [] }
      if (sub === 'hip_thrust' || /hip thrust|glute bridge/.test(n))
        return { primary: 'hinge', secondary: [] }
      if (sub === 'lunge' || /lunge|split squat|step.?up|bulgarian/.test(n))
        return { primary: 'lunge', secondary: [] }
      return { primary: 'squat', secondary: [] }
    case 'lower_pull':
      return { primary: 'hinge', secondary: [] }
    case 'upper_push_h':
      if (/\bfly\b|flye|crossover|pec deck|cable cross/.test(n))
        return { primary: 'fly', secondary: [] }
      if (/incline|decline/.test(n))
        return { primary: 'incline_push', secondary: ['horizontal_push'] }
      return { primary: 'horizontal_push', secondary: [] }
    case 'upper_push_v':
      return { primary: 'vertical_push', secondary: [] }
    case 'upper_pull_h':
      if (/rear delt|face pull/.test(n))
        return { primary: 'shoulder_isolation', secondary: ['horizontal_pull'] }
      return { primary: 'horizontal_pull', secondary: [] }
    case 'upper_pull_v':
      return { primary: 'vertical_pull', secondary: [] }
    case 'arm_flexion':
      if (/forearm|wrist/.test(n)) return { primary: 'forearm', secondary: [] }
      return { primary: 'bicep', secondary: [] }
    case 'arm_extension':
      return { primary: 'tricep', secondary: [] }
    case 'shoulder_isolation':
      return { primary: 'shoulder_isolation', secondary: [] }
    case 'core':
      if (/twist|rotation|woodchop/.test(n)) return { primary: 'core_rotation', secondary: [] }
      if (/side bend|lateral flex/.test(n))  return { primary: 'core_lateral', secondary: [] }
      if (/crunch|sit.?up|leg raise/.test(n)) return { primary: 'core_flexion', secondary: [] }
      return { primary: 'core_antiextension', secondary: [] }
    case 'cardio_conditioning':
      return { primary: 'cardio', secondary: [] }
    default:
      return { primary: 'other', secondary: [] }
  }
}

function ymoveClassToRole(cls: MovementClass): ExerciseRole {
  switch (cls) {
    case 'lower_push':
    case 'lower_pull':     return 'primary_compound'
    case 'upper_push_h':
    case 'upper_push_v':
    case 'upper_pull_h':
    case 'upper_pull_v':   return 'secondary_compound'
    case 'arm_flexion':
    case 'arm_extension':
    case 'shoulder_isolation': return 'isolation'
    case 'hip_abduction':  return 'accessory'
    case 'cardio_conditioning': return 'conditioning'
    case 'mobility_stretch':    return 'mobility'
    default: return 'unknown'
  }
}

// Classify any Exercise (ExerciseDB or YMove) into a uniform ExerciseClassification.
// For ymv: exercises, reads ymoveCategory from ExerciseMeta so cardio/category-gated
// movement classes resolve correctly without a second catalog query.
export function classifyAnyExercise(exercise: Exercise): ExerciseClassification {
  if (!isYmvId(exercise.id) && !getAthleticExercise(exercise.id)) return classifyExercise(exercise)
  const category = (exercise as ExerciseMeta).ymoveCategory ?? null
  const cls = classifyYmoveExercise({ name: exercise.name, equipment: exercise.equipment, category })
  const { primary, secondary } = ymoveClassToMovementPattern(cls.movementClass, cls.movementSubclass, exercise.name)
  const conf: ClassificationConfidence =
    cls.confidence === 'high'   ? 'high'
    : cls.confidence === 'medium' ? 'medium'
    : 'needs_review'
  return {
    primaryMovementPattern:    primary,
    secondaryMovementPatterns: secondary,
    movementFamily:            'unknown' as MovementFamily,
    exerciseRole:              ymoveClassToRole(cls.movementClass),
    laterality:                'bilateral',
    classificationConfidence:  conf,
  }
}

// DB-level retrieval hints per movement pattern. Applied as an OR WHERE clause when
// movementPattern is provided, ensuring exercises reach the query regardless of catalog
// insertion order. The post-classification filter at line ~245 remains the source of
// truth — these hints widen the scan to the right candidates; false-positives are
// still removed by classification.
export const PATTERN_DB_HINTS: Partial<Record<string, { categories: string[]; nameKeywords: string[] }>> = {
  vertical_pull:      { categories: ['Pull', 'calisthenics'],
                        nameKeywords: ['pulldown', 'pull-up', 'pull up', 'chin-up', 'chin up'] },
  horizontal_pull:    { categories: ['Back'],
                        nameKeywords: ['row', 'pull'] },
  horizontal_push:    { categories: ['Chest', 'Push'],
                        nameKeywords: ['bench', 'chest press', 'push-up', 'push up', 'pushup'] },
  incline_push:       { categories: ['Chest', 'Push'],
                        nameKeywords: ['incline', 'decline', 'fly', 'flye', 'crossover', 'pec deck'] },
  fly:                { categories: ['Chest'],
                        nameKeywords: ['fly', 'flye', 'crossover', 'pec deck'] },
  vertical_push:      { categories: ['Shoulders'],
                        nameKeywords: ['overhead press', 'shoulder press', 'military press', 'push press'] },
  shoulder_isolation: { categories: ['Shoulders'],
                        nameKeywords: ['lateral raise', 'front raise', 'face pull', 'shrug', 'rear delt'] },
  squat:              { categories: ['Legs'],
                        nameKeywords: ['squat'] },
  hinge:              { categories: ['Legs', 'Back'],
                        nameKeywords: ['deadlift', 'rdl', 'romanian', 'hip thrust', 'glute bridge', 'good morning'] },
  lunge:              { categories: ['Legs'],
                        nameKeywords: ['lunge', 'split squat', 'step-up', 'step up', 'bulgarian'] },
  calf:               { categories: ['Legs'],
                        nameKeywords: ['calf'] },
  bicep:              { categories: ['Arms', 'Arms - Biceps'],
                        nameKeywords: ['curl'] },
  tricep:             { categories: ['Arms', 'Arms - Triceps'],
                        nameKeywords: ['tricep', 'pushdown', 'extension', 'dip'] },
  core_antiextension: { categories: ['Core', 'CORE'],
                        nameKeywords: ['plank', 'pallof', 'rollout', 'hollow', 'dead bug'] },
  // Cardio exercises are diffuse across the alphabet (~80 entries spanning '8' to 'W').
  // The category hint scopes the query to cardio/hiit-cardio rows only; the scan take
  // is raised to 300 so the full domain is reachable regardless of alphabetical position.
  cardio:             { categories: ['cardio', 'hiit-cardio'], nameKeywords: ['run', 'jog', 'walking'] },
}

// YMove-first search. When YMOVE_CATALOG_ENABLED=true and db is provided, searches
// the YMove catalog plus explicit named first-party drills — legacy ExerciseDB results are NOT merged. This prevents
// ExerciseDB from crowding out YMove exercises and ensures honest no-match behavior:
// if YMove has no suitable result, an empty list is returned rather than a silent
// ExerciseDB fallback. ExerciseDB resolution is preserved for existing legacy records
// via validateExerciseIdAsync and getExerciseById.
//
// When flag is off or db is omitted, falls through to ExerciseDB-only behavior.
export async function executeExerciseSearchAsync(
  params: ExerciseSearchParams,
  db?: PrismaClient,
): Promise<ExerciseSummary[]> {
  if (!db || process.env.YMOVE_CATALOG_ENABLED !== 'true') return executeExerciseSearch(params)

  const { query = '', bodyPart = 'all', equipment, muscle, movementPattern, limit = 15 } = params
  const safeLimit = Math.min(limit, 100)

  const hints = movementPattern ? (PATTERN_DB_HINTS[movementPattern] ?? null) : null
  const hintFilter = hints ? {
    OR: [
      { category: { in: hints.categories } },
      ...hints.nameKeywords.map(kw => ({ name: { contains: kw, mode: 'insensitive' as const } })),
    ],
  } : {}

  // Cardio exercises span the full alphabet (~80 rows, from '8 Count' to 'Wall March').
  // Using the same 3× heuristic as other patterns would truncate at the first 24 rows
  // and never reach stationary bikes (rank 43+) or treadmills (rank 58+). A fixed
  // upper bound of 300 covers the full cardio domain without inflating strength searches.
  const scanTake = movementPattern === 'cardio' ? 300 : safeLimit * 3

  const ymoveRows = await db.ymoveExerciseCatalog.findMany({
    where: {
      NOT:       { curationStatus: 'duplicate' },
      ...(query     ? { name:      { contains: query,     mode: 'insensitive' } } : {}),
      ...(equipment ? { equipment: { contains: equipment, mode: 'insensitive' } } : {}),
      ...hintFilter,
    },
    orderBy: { name: 'asc' },
    select: { ymoveId: true, name: true, equipment: true, category: true, primaryMuscleGroup: true },
    take: scanTake,
  })

  const originals: ExerciseSummary[] = query.trim() ? searchAthleticExercises({ q: query }).flatMap(ex => {
    const c = classifyAnyExercise(ex)
    if (equipment && gymEquipmentKey(ex.equipment) !== gymEquipmentKey(equipment)) return []
    if (bodyPart !== 'all' && ex.bodyPart !== bodyPart.toLowerCase()) return []
    if (muscle && ![ex.target, ...ex.secondaryMuscles].some(m => m.toLowerCase().includes(muscle.toLowerCase()))) return []
    if (movementPattern && c.primaryMovementPattern !== movementPattern && !c.secondaryMovementPatterns.includes(movementPattern as MovementPattern)) return []
    return [{ id: ex.id, name: ex.name, bodyPart: ex.bodyPart, equipment: ex.equipment, target: ex.target, secondaryMuscles: ex.secondaryMuscles,
      movementPattern: c.primaryMovementPattern, secondaryMovementPatterns: c.secondaryMovementPatterns,
      movementFamily: c.movementFamily, exerciseRole: c.exerciseRole, laterality: c.laterality, classificationConfidence: c.classificationConfidence }]
  }) : []
  const ymoveResults: ExerciseSummary[] = []
  const ymoveSubtypes: ReturnType<typeof inferCardioSubtype>[] = []

  for (const row of ymoveRows) {
    const cls = classifyYmoveExercise({ name: row.name, equipment: row.equipment, category: row.category })
    const { primary, secondary } = ymoveClassToMovementPattern(cls.movementClass, cls.movementSubclass, row.name)

    if (movementPattern && primary !== movementPattern && !secondary.includes(movementPattern as MovementPattern)) continue
    if (muscle) {
      const m = muscle.toLowerCase()
      if (!(row.primaryMuscleGroup ?? '').toLowerCase().includes(m)) continue
    }
    const running = athleticProfile(row.name, row.category)?.family === 'fam_running'
    if (bodyPart && bodyPart !== 'all') {
      const bp = running ? 'cardio' : muscleGroupToBodyPart(row.primaryMuscleGroup)
      if (bp !== bodyPart.toLowerCase()) continue
    }

    const conf: ClassificationConfidence =
      cls.confidence === 'high' ? 'high' : cls.confidence === 'medium' ? 'medium' : 'needs_review'
    ymoveResults.push({
      id:                        formatYmvId(row.ymoveId),
      name:                      row.name,
      bodyPart:                  running ? 'cardio' : muscleGroupToBodyPart(row.primaryMuscleGroup),
      equipment:                 row.equipment ?? 'unknown',
      target:                    running ? 'cardio' : row.primaryMuscleGroup ?? 'unknown',
      secondaryMuscles:          [],
      movementPattern:           primary,
      secondaryMovementPatterns: secondary,
      movementFamily:            'unknown' as MovementFamily,
      exerciseRole:              ymoveClassToRole(cls.movementClass),
      laterality:                'bilateral',
      classificationConfidence:  conf,
    })
    ymoveSubtypes.push(inferCardioSubtype(row.name))
  }

  // For cardio searches: build a subtype-diverse pool so both gym and bodyweight
  // users receive viable options after downstream equipment filtering.
  //
  // Policy:
  //   1. One exercise per distinct cardio machine type (air bike, rowing machine,
  //      stationary bike, treadmill), preferring the simplest name per type.
  //      These serve gym users; they are filtered out for bodyweight-only users.
  //   2. Fill remaining slots from general bodyweight cardio (null subtype), then
  //      interval and agility — always available after equipment filtering.
  //   3. Running mechanics drills (A Steps, B Steps, etc.) are appended last;
  //      they remain in the pool for legitimate short-drill use but cannot fill
  //      the pool at the expense of sustained aerobic options.
  //
  // This prevents alphabetical ordering from filling all slots with early-alphabet
  // drills while ensuring bodyweight users are never left without conditioning options.
  if (movementPattern === 'cardio') {
    // Pass 1 — one exercise per machine type, shortest name wins (simplest variant)
    const machineOptions: ExerciseSummary[] = []
    const seenMachineEq = new Set<string>()
    // Sort continuous_aerobic candidates: within each equipment type, prefer shortest name
    const continuousCandidates = ymoveResults
      .map((ex, i) => ({ ex, sub: ymoveSubtypes[i] }))
      .filter(({ sub, ex }) => sub === 'continuous_aerobic' && (normalizeYmoveEquipment(ex.equipment) === null || athleticProfile(ex.name)?.family === 'fam_running'))
      .sort((a, b) =>
        a.ex.equipment === b.ex.equipment
          ? a.ex.name.length - b.ex.name.length || a.ex.name.localeCompare(b.ex.name)
          : a.ex.equipment.localeCompare(b.ex.equipment),
      )
    for (const { ex } of continuousCandidates) {
      const eq = ex.equipment.toLowerCase()
      if (!seenMachineEq.has(eq)) {
        seenMachineEq.add(eq)
        machineOptions.push(ex)
      }
    }

    // Pass 2 — bodyweight general/interval/agility (excludes running_drill and activation)
    const bodyweightFill: ExerciseSummary[] = []
    for (let i = 0; i < ymoveResults.length; i++) {
      const sub = ymoveSubtypes[i]
      const eq  = ymoveResults[i].equipment.toLowerCase()
      if (sub === 'running_drill' || sub === 'activation') continue
      if (sub === 'continuous_aerobic') continue  // already handled in pass 1
      if (normalizeYmoveEquipment(eq) === 'bodyweight') {
        bodyweightFill.push(ymoveResults[i])
      }
    }

    // Pass 3 — non-bodyweight non-machine options (battle rope, kettlebell, etc.)
    const otherFill: ExerciseSummary[] = []
    for (let i = 0; i < ymoveResults.length; i++) {
      const sub = ymoveSubtypes[i]
      const eq  = ymoveResults[i].equipment.toLowerCase()
      if (sub === 'running_drill' || sub === 'activation' || sub === 'continuous_aerobic') continue
      if (normalizeYmoveEquipment(eq) !== 'bodyweight') {
        otherFill.push(ymoveResults[i])
      }
    }

    // Pass 4 — running drills last (eligible for short-drill sessions, not conditioning default)
    const drillFill = ymoveResults.filter((_, i) => ymoveSubtypes[i] === 'running_drill')

    const diverse = [
      ...machineOptions,
      ...bodyweightFill,
      ...otherFill,
      ...drillFill,
    ]
    // Deduplicate (a result cannot appear in two passes)
    const seen = new Set<string>()
    const deduped: ExerciseSummary[] = []
    for (const ex of diverse) {
      if (!seen.has(ex.id)) { seen.add(ex.id); deduped.push(ex) }
    }
    return [...originals, ...deduped].slice(0, safeLimit)
  }

  ymoveResults.sort((a, b) => (ROLE_PRIORITY[a.exerciseRole] ?? 7) - (ROLE_PRIORITY[b.exerciseRole] ?? 7))
  return [...originals, ...ymoveResults].slice(0, safeLimit)
}

// Validate an exercise ID across all supported spaces with server-side catalog verification.
// CRITICAL: ymv: IDs require YMOVE_CATALOG_ENABLED=true AND a live DB catalog check.
// isYmvId() alone is not sufficient — the ID must exist in the catalog.
// When db is omitted (tests), ymv: IDs are treated as invalid (same as flag-off behavior).
// Returns ExerciseMeta so ymoveCategory is available to classifyAnyExercise.
export async function validateExerciseIdAsync(
  id: string,
  _userId?: string,
  db?: PrismaClient,
): Promise<ExerciseMeta | null> {
  if (isYmvId(id)) {
    if (!db || process.env.YMOVE_CATALOG_ENABLED !== 'true') return null
    const bareId = parseYmvId(id)
    if (!bareId) return null
    const row = await db.ymoveExerciseCatalog.findUnique({
      where:  { ymoveId: bareId },
      select: { ymoveId: true, name: true, equipment: true, category: true, primaryMuscleGroup: true },
    })
    if (!row) return null
    return {
      id:               formatYmvId(row.ymoveId),
      name:             row.name,
      bodyPart:         muscleGroupToBodyPart(row.primaryMuscleGroup),
      equipment:        row.equipment ?? 'unknown',
      target:           row.primaryMuscleGroup ?? 'unknown',
      secondaryMuscles: [],
      instructions:     [],
      description:      '',
      ymoveCategory:    row.category,
    }
  }
  return getExerciseById(id) ?? null
}

export const SEARCH_EXERCISES_TOOL = {
  type: 'function' as const,
  function: {
    name: 'search_exercises',
    description:
      'Search the Involved exercise library. Results may include ymv:-prefixed IDs from the YMove catalog alongside standard ExerciseDB IDs — use all returned IDs exactly as given. Each result includes movementPattern, movementFamily, exerciseRole, and laterality from the Involved classification layer — these are derived from the exercise name, NOT blindly from ExerciseDB bodyPart/target. Use movementPattern filter when filling a specific training role. Use movementFamily to detect redundancy across variations. Always search before selecting exercise IDs. Never invent IDs.',
    parameters: {
      type: 'object',
      properties: {
        query:     { type: 'string', description: 'Exercise name or keyword search' },
        bodyPart:  { type: 'string', description: 'Body part: back, chest, shoulders, upper arms, lower arms, upper legs, lower legs, waist, neck, cardio' },
        equipment: { type: 'string', description: 'Equipment type, e.g. barbell, dumbbell, cable, body weight, machine, kettlebell' },
        muscle:    { type: 'string', description: 'Target or secondary muscle to filter by, e.g. glutes, hamstrings, lats, quads' },
        movementPattern: {
          type: 'string',
          description: 'PREFERRED filter for role-based search. Values: squat, hinge, lunge, calf, horizontal_push, incline_push, fly, vertical_push, shoulder_isolation, vertical_pull, horizontal_pull, bicep, tricep, forearm, core_antiextension, core_flexion, core_rotation, core_lateral, carry, cardio, olympic_power, other. Use this instead of bodyPart when you have a specific training role to fill.',
        },
        limit: { type: 'number', description: 'Max results (default 15, max 20)' },
      },
      required: [],
    },
  },
}
