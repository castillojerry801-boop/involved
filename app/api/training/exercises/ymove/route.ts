import 'server-only'
import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { formatYmvId } from '@/lib/exercises/identity'
import { exerciseAliasQueries } from '@/lib/exercises/workout-aliases'
import { classifyYmoveExercise } from '@/lib/ymove/classify'
import { ymoveEquipmentForGym } from '@/lib/training/gym-equipment'
import { searchAthleticExercises } from '@/lib/exercises/athletic'
import { athleticProfile, athleticTrackingType, normalizeAthleticName } from '@/lib/training/athletic-classification'
import { normalizeYmoveEquipment } from '@/lib/ymove/hierarchy-scorer'

// Reverse of YMOVE_EQ_MAP in lib/ymove/hierarchy-scorer.ts.
// Maps each EqFamily value back to the raw equipment strings that produce it.
// Kept in sync manually — update whenever hierarchy-scorer's YMOVE_EQ_MAP changes.
const EQFAMILY_TO_YMOVE_EQUIPMENT: Record<string, string[]> = {
  barbell:    ['barbell'],
  trap_bar:   ['trap bar'],
  dumbbell:   ['dumbbell'],
  smith:      ['smith machine'],
  cable:      ['cable'],
  kettlebell: ['kettlebell'],
  machine:    ['machine'],
  band:       ['band', 'mini band'],
  bodyweight: ['bodyweight', 'body weight'],
  weighted:   ['weighted vest'],
}

// ── Feature flag ──────────────────────────────────────────────────────────────
// Default-off. Set YMOVE_CATALOG_ENABLED=true in .env.local to enable for
// development/testing. Do not expose to users until write paths support ymv: IDs.

function isCatalogEnabled(): boolean {
  return process.env.YMOVE_CATALOG_ENABLED === 'true'
}

const MAX_LIMIT = 100

// ── Movement family classification cache ──────────────────────────────────────
// Movement family is computed from name+equipment+category (not stored in DB).
// To support accurate SQL-level pagination and totals for movement-filtered
// queries, we build an in-memory index once per serverless instance (refreshed
// after TTL) and translate ?movement= into ymoveId IN (...) before the DB query.
//
// Cache structure: ymoveId → movementFamilyId | null

interface MovementCache {
  map: Map<string, string[]>
  loadedAt: number
}

let movementCache: MovementCache | null = null
const MOVEMENT_CACHE_TTL_MS = 5 * 60 * 1000 // 5 minutes

async function getMovementFamilyMap(): Promise<Map<string, string[]>> {
  if (movementCache && Date.now() - movementCache.loadedAt < MOVEMENT_CACHE_TTL_MS) {
    return movementCache.map
  }
  const rows = await prisma.ymoveExerciseCatalog.findMany({
    where: { NOT: { curationStatus: 'duplicate' } },
    select: { ymoveId: true, name: true, equipment: true, category: true },
  })
  const map = new Map<string, string[]>()
  for (const r of rows) {
    const cls = classifyYmoveExercise({ name: r.name, equipment: r.equipment, category: r.category })
    map.set(r.ymoveId, cls.movementFamilyIds ?? (cls.movementFamilyId ? [cls.movementFamilyId] : []))
  }
  movementCache = { map, loadedAt: Date.now() }
  return map
}

/** Resets the module-level cache. Test use only. */
export function _resetMovementCacheForTest(): void {
  movementCache = null
}

/**
 * GET /api/training/exercises/ymove
 *
 * Read-only YMove catalog search. Returns exercises in ExerciseMeta-compatible
 * shape with ymv:-prefixed IDs.
 *
 * Query params:
 *   ?q=bench              — full-text name search (case-insensitive contains)
 *   ?equipment=barbell    — exact equipment string match (YMove API value)
 *   ?movement=fam_chest_press — movement family filter; translated to ymoveId IN
 *                               via in-memory classification cache so count/pages
 *                               accurately reflect only matching exercises
 *   ?eqFamily=barbell     — single normalised equipment family filter (SQL-level)
 *   ?eqFamilies=barbell,dumbbell — multi-family filter; SQL-level via equipment IN
 *   ?page=1&limit=50      — pagination (max 100 per page)
 *
 * Response shape (per item):
 *   id            — "ymv:<ymoveId>"
 *   name          — YMove exercise name
 *   bodyPart      — derived from primaryMuscleGroup
 *   equipment     — YMove equipment string ("barbell", "dumbbell", …) or "unknown"
 *   target        — YMove primaryMuscleGroup or "unknown"
 *   source        — always "ymove"
 *   ymoveId       — bare UUID
 *   thumbnailMediaId — thumbnail proxy UUID or null
 *   movementFamilyId — classified movement family or null
 *   eqFamily      — normalised equipment family or null
 *   variations    — array of detected variation tags
 *   classification.confidence — "high" | "medium" | "low"
 */
export async function GET(req: NextRequest) {
  if (!isCatalogEnabled()) {
    return NextResponse.json(
      { error: 'YMove catalog is not enabled on this environment.' },
      { status: 404 },
    )
  }

  const sp         = req.nextUrl.searchParams
  const rawQuery   = (sp.get('q') ?? '').trim()
  const sportsQuery = /^sports?[-\s]+performance$/i.test(rawQuery)
  const q          = sportsQuery ? '' : rawQuery
  const equipment  = (sp.get('equipment') ?? '').trim()
  const requestedMovement = (sp.get('movement') ?? '').trim()
  // Treat the former filter label as a search keyword, intersecting it with any selected family.
  const movement   = requestedMovement || (sportsQuery ? 'fam_sports_performance' : '')
  const eqFamily   = (sp.get('eqFamily') ?? '').trim()
  // Comma-separated EqFamily values for multi-family profile filtering
  const eqFamilies = (sp.get('eqFamilies') ?? '').split(',').map(s => s.trim()).filter(Boolean)
  const gymEquipment = sp.has('gymEquipment') ? (sp.get('gymEquipment') ?? '').split(',').map(s => s.trim()).filter(Boolean).slice(0, 100) : null
  const page       = Math.max(1, parseInt(sp.get('page') ?? '1', 10))
  const limit      = Math.min(Math.max(1, parseInt(sp.get('limit') ?? '50', 10)), MAX_LIMIT)
  const offset     = (page - 1) * limit

  // Build Prisma where clause
  const where: Prisma.YmoveExerciseCatalogWhereInput = {
    // Exclude entries that curation has marked as duplicates
    NOT: { curationStatus: 'duplicate' },
  }

  if (q) {
    const queries=exerciseAliasQueries(q)
    if(queries.length===1) where.name = { contains: q, mode: 'insensitive' }
    else where.OR = queries.map(name=>({name:{contains:name,mode:'insensitive'}}))
  }

  if (equipment) {
    where.equipment = { equals: equipment, mode: 'insensitive' }
  } else if (eqFamilies.length > 0) {
    // Translate EqFamily values to stored equipment strings so the SQL WHERE
    // clause (and therefore count()) reflects the profile filter.
    const allowedStrings = eqFamilies.flatMap(f => EQFAMILY_TO_YMOVE_EQUIPMENT[f] ?? [])
    if (allowedStrings.length === 0) {
      return NextResponse.json({ items: [], total: 0, page, limit, pages: 0 })
    }
    where.equipment = { in: allowedStrings, mode: 'insensitive' }
  } else if (eqFamily) {
    // Single-family pill: SQL translation so pagination and totals are accurate.
    const familyStrings = EQFAMILY_TO_YMOVE_EQUIPMENT[eqFamily] ?? []
    if (familyStrings.length === 0) {
      return NextResponse.json({ items: [], total: 0, page, limit, pages: 0 })
    }
    where.equipment = { in: familyStrings, mode: 'insensitive' }
  }

  // Profile and equipment pills intersect; a filter pill cannot silently bypass My Gym.
  if (gymEquipment !== null) where.AND = [{ equipment: { in: ymoveEquipmentForGym(gymEquipment), mode: 'insensitive' } }]

  // Movement filter: translate to ymoveId IN (matchingIds) so both count() and
  // findMany() operate on the correct filtered set. This gives accurate total/pages
  // and eliminates the over-fetch + client-dedup workaround.
  let providerMatches = true
  if (movement) {
    const movMap = await getMovementFamilyMap()
    const matchingIds: string[] = []
    for (const [id, fam] of movMap) {
      if (fam.includes(movement) && (!sportsQuery || fam.includes('fam_sports_performance'))) matchingIds.push(id)
    }
    providerMatches = matchingIds.length > 0
    where.ymoveId = { in: matchingIds }
  }

  // First-party athletic drills are global, stable IDs, not fake YMove records.
  // For relevant searches/filters include them ahead of provider rows; the unfiltered
  // default catalog keeps its existing order, with originals at the end.
  const originals = searchAthleticExercises({ q, movement: movement || undefined, equipment: equipment || undefined, gymEquipment })
    .filter(ex => !sportsQuery || athleticProfile(ex.name)?.sports)
    .filter(ex => (!eqFamily || normalizeYmoveEquipment(ex.equipment) === eqFamily)
      && (!eqFamilies.length || eqFamilies.includes(normalizeYmoveEquipment(ex.equipment) ?? '')))
    .map(ex => ({
      ...ex,
      source: 'involved' as const,
      movementFamilyId: athleticProfile(ex.name)?.family ?? null,
      eqFamily: normalizeYmoveEquipment(ex.equipment),
      hasVideo: false,
      thumbnailMediaId: null,
      variations: [],
      classification: { movementClass: 'cardio_conditioning', movementSubclass: classifyYmoveExercise({ name: ex.name, equipment: ex.equipment, category: null }).movementSubclass, eqSource: 'raw', confidence: 'high' },
    }))
  const prefix = Boolean(q || movement || equipment || eqFamily || eqFamilies.length)
  const originalPage = prefix ? originals.slice(offset, offset + limit) : []
  const dbOffset = prefix ? Math.max(0, offset - originals.length) : offset
  const dbLimit = limit - originalPage.length
  const [providerTotal, rows] = await Promise.all([
    providerMatches ? prisma.ymoveExerciseCatalog.count({ where }) : Promise.resolve(0),
    !providerMatches || dbLimit === 0 ? Promise.resolve([]) : prisma.ymoveExerciseCatalog.findMany({
      where,
      select: {
        ymoveId:           true,
        name:              true,
        equipment:         true,
        category:          true,
        primaryMuscleGroup: true,
        thumbnailMediaId:  true,
        hasVideo:          true,
      },
      orderBy: { name: 'asc' },
      skip:    dbOffset,
      take:    dbLimit,
    }),
  ])

  const items = rows
    .map(row => {
      const cls = classifyYmoveExercise({
        name:      row.name,
        equipment: row.equipment,
        category:  row.category,
      })

      // Safety nets: post-filters catch discrepancies between SQL mapping and the
      // classifier, and also enforce correctness in environments where the WHERE
      // clause is not applied (e.g. mocked tests).
      if (movement && !(cls.movementFamilyIds ?? [cls.movementFamilyId]).includes(movement as never)) return null
      if (sportsQuery && !athleticProfile(row.name, row.category)?.sports) return null
      if (eqFamily && cls.eqFamily !== eqFamily) return null
      if (eqFamilies.length > 0 && !eqFamilies.includes(cls.eqFamily ?? '')) return null

      return {
        id:               formatYmvId(row.ymoveId),
        name:             row.name,
        bodyPart:         athleticProfile(row.name, row.category)?.family === 'fam_running' ? 'cardio' : muscleGroupToBodyPart(row.primaryMuscleGroup),
        equipment:        row.equipment ?? 'unknown',
        target:           athleticProfile(row.name, row.category)?.family === 'fam_running' ? 'cardio' : row.primaryMuscleGroup ?? 'unknown',
        trackingType:     athleticTrackingType(row.name, row.category, row.equipment),
        secondaryMuscles: [] as string[],
        instructions:     [] as string[],
        description:      '',
        source:           'ymove' as const,
        ymoveId:          row.ymoveId,
        ymoveCategory:    row.category ?? null,
        thumbnailMediaId: row.thumbnailMediaId ?? null,
        hasVideo:         row.hasVideo,
        movementFamilyId: cls.movementFamilyId,
        eqFamily:         cls.eqFamily,
        variations:       cls.variations,
        classification:   {
          movementClass:    cls.movementClass,
          movementSubclass: cls.movementSubclass,
          eqSource:         cls.eqSource,
          confidence:       cls.confidence,
        },
      }
    })
    .filter(Boolean)

  // Exact name matches outrank incidental substring matches on the current page.
  const suffix = !prefix ? originals.slice(Math.max(0, offset - providerTotal), Math.max(0, offset - providerTotal) + Math.max(0, limit - Math.max(0, providerTotal - offset))) : []
  const total = providerTotal + originals.length
  const combined = [...originalPage, ...items, ...suffix]
  if (q) combined.sort((a, b) => Number(normalizeAthleticName(b!.name) === normalizeAthleticName(q)) - Number(normalizeAthleticName(a!.name) === normalizeAthleticName(q)))
  return NextResponse.json({
    items: combined,
    total,
    page,
    limit,
    pages: Math.ceil(total / limit),
  })
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function muscleGroupToBodyPart(muscleGroup: string | null): string {
  if (!muscleGroup) return 'unknown'
  const m = muscleGroup.toLowerCase()
  if (/chest|pec/.test(m))                           return 'chest'
  if (/back|lat|rhomboid|trap|erector/.test(m))      return 'back'
  if (/shoulder|delt/.test(m))                       return 'shoulders'
  if (/bicep|forearm|lower arm/.test(m))             return 'upper arms'
  if (/tricep/.test(m))                              return 'upper arms'
  if (/quad|hamstring|glute|hip|calf|leg/.test(m))   return 'upper legs'
  if (/calf|gastrocnemius|soleus/.test(m))           return 'lower legs'
  if (/core|abs|abdominal|oblique/.test(m))          return 'waist'
  if (/neck/.test(m))                                return 'neck'
  if (/cardio/.test(m))                              return 'cardio'
  return 'unknown'
}
