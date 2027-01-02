/**
 * Exercise name matching for CSV imports.
 *
 * Strategy (in order):
 *   1. Exact normalized name match (confidence 1.0)
 *   2. Strip parenthetical qualifiers, retry (confidence 0.9)
 *   3. Known alias substitution, retry (confidence 0.85)
 *   4. Longest substring containment (confidence 0.6)
 *
 * Source scope: YMove catalog + user's custom exercises.
 * ExerciseDB (static catalog) names are intentionally excluded — those IDs
 * are not in the YMove catalog and would require a separate lookup path.
 */

import 'server-only'
import type { PrismaClient } from '@prisma/client'
import { formatYmvId, parseYmvId } from '@/lib/exercises/identity'
import { customToMeta } from '@/lib/training/custom-exercises'

export interface MatchResult {
  exerciseId: string
  name: string
  confidence: number
}

export type ExerciseMatchMap = Map<string, MatchResult | null>

/** Normalize a name for comparison: lowercase, collapse whitespace, strip punctuation. */
function normalize(name: string): string {
  return name
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')     // strip "(qualifier)"
    .replace(/[^a-z0-9 ]/g, ' ')  // symbols → space
    .replace(/\s+/g, ' ')
    .trim()
}

/** Known abbreviation expansions applied after normalization. */
const ALIASES: [RegExp, string][] = [
  [/\bbb\b/g,  'barbell'],
  [/\bdb\b/g,  'dumbbell'],
  [/\brdl\b/g, 'romanian deadlift'],
  [/\bohp\b/g, 'overhead press'],
  [/\bsdl\b/g, 'sumo deadlift'],
  [/\bbgss\b/g, 'bulgarian split squat'],
  [/\bpec dec\b/g, 'pec deck'],
  [/\bcgbp\b/g, 'close grip bench press'],
]

function expandAliases(normalized: string): string {
  let s = normalized
  for (const [pattern, replacement] of ALIASES) {
    s = s.replace(pattern, replacement)
  }
  return s.replace(/\s+/g, ' ').trim()
}

/** All entries in the searchable catalog. */
interface CatalogEntry {
  id: string          // fully-qualified exercise ID (e.g. ymv:xxx or custom-xxx)
  name: string        // display name
  normalized: string  // normalize(name)
  expanded: string    // expandAliases(normalized)
}

async function buildCatalog(userId: string, db: PrismaClient): Promise<CatalogEntry[]> {
  const [ymvRows, customRows] = await Promise.all([
    db.ymoveExerciseCatalog.findMany({ select: { ymoveId: true, name: true } }),
    db.customExercise.findMany({ where: { userId }, select: { id: true, name: true } }),
  ])

  const entries: CatalogEntry[] = []

  for (const row of ymvRows) {
    const id = formatYmvId(row.ymoveId)
    const norm = normalize(row.name)
    entries.push({ id, name: row.name, normalized: norm, expanded: expandAliases(norm) })
  }
  for (const row of customRows) {
    const norm = normalize(row.name)
    entries.push({ id: row.id, name: row.name, normalized: norm, expanded: expandAliases(norm) })
  }

  return entries
}

function findBest(query: string, catalog: CatalogEntry[]): MatchResult | null {
  const normQuery    = normalize(query)
  const expandQuery  = expandAliases(normQuery)
  const normNoParens = normalize(query)   // already stripped in normalize()

  // Pass 1: exact normalized match
  for (const entry of catalog) {
    if (entry.normalized === normQuery || entry.expanded === normQuery) {
      return { exerciseId: entry.id, name: entry.name, confidence: 1.0 }
    }
  }

  // Pass 2: alias-expanded match
  for (const entry of catalog) {
    if (entry.expanded === expandQuery || entry.normalized === expandQuery) {
      return { exerciseId: entry.id, name: entry.name, confidence: 0.85 }
    }
  }

  // Pass 3: longest substring containment (query inside catalog name or vice versa)
  let bestEntry: CatalogEntry | null = null
  let bestLen = 0
  const minLen = Math.min(normQuery.length, 5)

  if (normQuery.length >= minLen) {
    for (const entry of catalog) {
      if (entry.normalized.includes(normQuery) || normQuery.includes(entry.normalized)) {
        const overlap = Math.min(entry.normalized.length, normQuery.length)
        if (overlap > bestLen) {
          bestLen = overlap
          bestEntry = entry
        }
      } else if (entry.expanded.includes(expandQuery) || expandQuery.includes(entry.expanded)) {
        const overlap = Math.min(entry.expanded.length, expandQuery.length)
        if (overlap > bestLen) {
          bestLen = overlap
          bestEntry = entry
        }
      }
    }
  }

  if (bestEntry) {
    return { exerciseId: bestEntry.id, name: bestEntry.name, confidence: 0.6 }
  }

  return null
}

/**
 * Match a list of exercise source names to catalog IDs.
 * Returns a Map keyed by the original source name.
 * Entries with no match are null.
 */
export async function matchExerciseNames(
  names: string[],
  userId: string,
  db: PrismaClient,
): Promise<ExerciseMatchMap> {
  const uniqueNames = [...new Set(names.filter(n => n.trim()))]
  const catalog = await buildCatalog(userId, db)
  const result: ExerciseMatchMap = new Map()

  for (const name of uniqueNames) {
    result.set(name, findBest(name, catalog))
  }

  return result
}
