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
import { athleticExercises } from '@/lib/exercises/athletic'
import type { PrismaClient } from '@prisma/client'
import { formatYmvId } from '@/lib/exercises/identity'

export interface MatchCandidate {
  exerciseId: string
  name: string
  confidence: number
}

export type MatchKind = 'exact' | 'alias' | 'ambiguous' | 'none'

export interface ExerciseMatchResult {
  kind: MatchKind
  candidates: MatchCandidate[]  // 1 for exact/alias, N≥2 for ambiguous, 0 for none
}

/** @deprecated Use ExerciseMatchResult */
export interface MatchResult {
  exerciseId: string
  name: string
  confidence: number
}

export type ExerciseMatchMap = Map<string, ExerciseMatchResult>

/** Normalize a name for comparison: lowercase, collapse whitespace, strip punctuation. */
function normalize(name: string): string {
  return name
    .toLowerCase()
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

  for (const row of athleticExercises) {
    const norm = normalize(row.name)
    entries.push({ id: row.id, name: row.name, normalized: norm, expanded: expandAliases(norm) })
  }
  return entries
}

function findBest(query: string, catalog: CatalogEntry[]): ExerciseMatchResult {
  const normQuery   = normalize(query)
  const expandQuery = expandAliases(normQuery)
  if (!normQuery) return { kind: 'none', candidates: [] }

  // Pass 1: exact normalized match — collect ALL exact matches
  const exactMatches = catalog.filter(
    e => e.normalized === normQuery || e.expanded === normQuery
  )
  if (exactMatches.length === 1) {
    return { kind: 'exact', candidates: [{ exerciseId: exactMatches[0].id, name: exactMatches[0].name, confidence: 1.0 }] }
  }
  if (exactMatches.length > 1) {
    // Multiple catalog entries with the same normalized name (e.g. different equipment variants)
    return {
      kind: 'ambiguous',
      candidates: exactMatches.map(e => ({ exerciseId: e.id, name: e.name, confidence: 1.0 })),
    }
  }

  // Pass 2: alias-expanded match — collect ALL alias matches
  const tokens = (name: string) => name.split(' ').sort().join(' ')
  const aliasMatches = catalog.filter(
    e => e.expanded === expandQuery || e.normalized === expandQuery || tokens(e.expanded) === tokens(expandQuery)
  )
  if (aliasMatches.length === 1) {
    return { kind: 'alias', candidates: [{ exerciseId: aliasMatches[0].id, name: aliasMatches[0].name, confidence: 0.85 }] }
  }
  if (aliasMatches.length > 1) {
    return {
      kind: 'ambiguous',
      candidates: aliasMatches.map(e => ({ exerciseId: e.id, name: e.name, confidence: 0.85 })),
    }
  }

  // Pass 3: substring containment — collect ALL matches (not just the longest)
  const minLen = 3
  const substringMatches: CatalogEntry[] = []

  if (normQuery.length >= minLen) {
    for (const entry of catalog) {
      if (
        entry.normalized.length >= minLen && (entry.normalized.includes(normQuery) || normQuery.includes(entry.normalized) ||
        entry.expanded.includes(expandQuery) || expandQuery.includes(entry.expanded))
      ) {
        substringMatches.push(entry)
      }
    }
  }

  if (substringMatches.length === 1) {
    return { kind: 'ambiguous', candidates: [{ exerciseId: substringMatches[0].id, name: substringMatches[0].name, confidence: 0.6 }] }
  }
  if (substringMatches.length > 1) {
    return {
      kind: 'ambiguous',
      candidates: substringMatches.map(e => ({ exerciseId: e.id, name: e.name, confidence: 0.6 })),
    }
  }

  return { kind: 'none', candidates: [] }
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
