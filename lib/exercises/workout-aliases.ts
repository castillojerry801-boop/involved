// Whole-name aliases. Keep equipment and movement variations distinct.
const aliases: Record<string, string> = {
  'isolation curl': 'Concentration Curl',
  'isolation bicep curl': 'Concentration Curl',
  'isolation biceps curl': 'Concentration Curl',
  'concentration curl': 'Concentration Curl',
  'dumbbell isolation curl': 'Dumbbell Concentration Curl',
  'dumbbell isolation bicep curl': 'Dumbbell Concentration Curl',
  'dumbbell isolation biceps curl': 'Dumbbell Concentration Curl',
  'dumbbell concentration curl': 'Dumbbell Concentration Curl',
  'cable isolation curl': 'Cable Concentration Curl',
  'cable concentration curl': 'Cable Concentration Curl',
  'dumbbell bicep curl': 'Dumbbell Curl',
  'dumbbell biceps curl': 'Dumbbell Curl',
  'dumbbell curl': 'Dumbbell Curl',
  'pull off press': 'Pallof Press',
  'pulloff press': 'Pallof Press',
  'palof press': 'Pallof Press',
  'palloff press': 'Pallof Press',
  'pallof press': 'Pallof Press',
  'rdl': 'Romanian Deadlift',
  'rdls': 'Romanian Deadlift',
  'rear foot elevated split squat': 'Bulgarian Split Squat',
  'bulgarian split squat': 'Bulgarian Split Squat',
  'running': 'Run',
  'outdoor run': 'Run',
  'outdoor running': 'Run',
  'run': 'Run',
}

export function exerciseAlias(name: string): string | undefined {
  const key = name.toLowerCase().trim().replace(/[-–—]+/g,' ')
    .replace(/\bdb\b/g,'dumbbell').replace(/\bbb\b/g,'barbell').replace(/\s+/g,' ')
    .replace(/\b(curl|squat|deadlift)s$/,'$1').replace(/\bpresses$/,'press')
  return Object.hasOwn(aliases,key) ? aliases[key] : undefined
}

// Search both ways so canonical queries can still find entries using an alias.
export function exerciseAliasQueries(name: string): string[] {
  const canonical = exerciseAlias(name)
  if (!canonical) return [name]
  return [...new Set([name, canonical, ...Object.keys(aliases).filter(key=>aliases[key]===canonical)])]
}
