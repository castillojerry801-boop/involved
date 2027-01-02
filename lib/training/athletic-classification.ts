// Training purpose is independent of the muscle group and provider category.
// Prefer specific exercise names; don't classify "sprinter lunge" as running.
export type AthleticFamily = 'fam_plyometrics' | 'fam_agility' | 'fam_running' | 'fam_sports_performance'
export type AthleticPrescription = 'reps' | 'time' | 'distance_time' | 'jump_distance'
export interface AthleticProfile {
  family: AthleticFamily
  prescription: AthleticPrescription
  trackingType: 'bodyweight' | 'cardio' | 'intervals'
  sports: boolean
}

export function normalizeAthleticName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

export function athleticProfile(name: string, category?: string | null): AthleticProfile | null {
  const n = normalizeAthleticName(name)
  // Simple continuous locomotion (not run-in-place, chair running, or exercise names with "sprinter").
  if (/^(?:(?:outdoor|trail|treadmill|treadmill incline|incline treadmill) )?(?:run|running|jog|jogging|walk|walking)$/.test(n)) {
    return { family: 'fam_running', prescription: 'distance_time', trackingType: 'cardio', sports: false }
  }
  if (/\b(?:ladder|icky shuffle|dot drill|cone weave|cone drill|t drill|shuttle|defensive slides?|backpedal|lateral shuffle|grapevine|grapevines|carioca|5 10 5|pro agility)\b/.test(n)
      && !/\b(?:climber|machine|band resisted)\b/.test(n)) {
    return { family: 'fam_agility', prescription: /\b(?:shuttle|5 10 5|t drill|pro agility|cone weave)\b/.test(n) ? 'distance_time' : 'time', trackingType: 'intervals', sports: true }
  }
  if (/\b(?:broad jump|broad jumps|standing long jump|lateral bound|lateral bounds)\b/.test(n)) {
    return { family: 'fam_plyometrics', prescription: 'jump_distance', trackingType: 'bodyweight', sports: true }
  }
  if (/\b(?:pogo|depth jump|box jump|box jumps|lateral hop|lateral hops|hop drill|hurdle hop|hurdle hops|skater jump|skater jumps|tuck jump|tuck jumps|jump squat|jump squats|squat jump|squat jumps|power skip)\b/.test(n)
      || /^(plyometric|plyometrics)$/i.test(category?.trim() ?? '')) {
    return { family: 'fam_plyometrics', prescription: 'reps', trackingType: 'bodyweight', sports: true }
  }
  if (/^(?:linear |outdoor |treadmill |treadmill incline )?sprints?$/.test(n)) {
    return { family: 'fam_sports_performance', prescription: 'distance_time', trackingType: 'intervals', sports: true }
  }
  if (/^(?:a skip|b skip|a step|a steps|b step|b steps|high knees|butt kicks)$/.test(n)) {
    return { family: 'fam_sports_performance', prescription: 'time', trackingType: 'intervals', sports: true }
  }
  return null
}

/** Secondary browse categories are not exercise identities or prescriptions. */
export function athleticBrowseFamilies(profile: AthleticProfile): (AthleticFamily | 'fam_cardio')[] {
  const families: (AthleticFamily | 'fam_cardio')[] = [profile.family]
  if (profile.sports) {
    if (!families.includes('fam_agility')) families.push('fam_agility')
    if (!families.includes('fam_sports_performance')) families.push('fam_sports_performance')
  }
  if (profile.family === 'fam_running') families.push('fam_cardio')
  return families
}

export function supportsDistanceTracking(name: string | undefined, trackingType: string): boolean {
  const profile = name ? athleticProfile(name) : null
  return trackingType === 'cardio' || trackingType === 'carry'
    || profile?.prescription === 'distance_time' || profile?.prescription === 'jump_distance'
}

/** Retain weight logging for weighted jump variations. */
export function athleticTrackingType(name: string, category?: string | null, equipment?: string | null) {
  const profile = athleticProfile(name, category)
  if (!profile) return undefined
  if (profile.trackingType === 'bodyweight' && /\b(?:barbell|dumbbell|kettlebell|weighted|medicine ball|cable|machine)\b/i.test(equipment ?? '')) return 'strength' as const
  return profile.trackingType
}

/** Use the saved miles/kilometres preference for endurance work; short
 * distances default to metres, with a per-exercise unit selector in the UI. */
export function defaultAthleticDistanceUnit(name: string | undefined, trackingType: string, preferred: 'mi' | 'km'): 'm' | 'mi' | 'km' {
  const profile = name ? athleticProfile(name) : null
  return profile?.family === 'fam_running' || (trackingType === 'cardio' && !profile) ? preferred : 'm'
}
