import 'server-only'
import { hasAppleIdentity, appleDisplayName } from '@/lib/supabase/apple-account'
import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { prisma } from '@/lib/prisma'
import { Prisma, type FitnessLevel } from '@prisma/client'

interface OnboardingBody {
  displayName?:  string    // Optional: Apple SIWA only provides name on first auth
  fitnessLevel:  FitnessLevel
  goalType:      string
  goalTitle:     string
  equipment:     string[]
  weeklyWorkouts: number
  weightKg?:     number
  heightCm?:     number
}

const VALID_FITNESS_LEVELS = new Set<FitnessLevel>(['beginner', 'intermediate', 'advanced'])
const VALID_GOAL_TYPES = new Set(['strength', 'body_comp', 'endurance', 'habit', 'custom', 'event'])

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json() as OnboardingBody

  if (!VALID_FITNESS_LEVELS.has(body.fitnessLevel)) return Response.json({ error: 'invalid fitnessLevel' }, { status: 400 })
  if (!body.goalTitle?.trim()) return Response.json({ error: 'goalTitle required' }, { status: 400 })

  const apple = hasAppleIdentity(user)
  const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : ''
  if (!apple && !displayName) return Response.json({ error: 'displayName required' }, { status: 400 })
  const suppliedName = apple ? appleDisplayName(user) : displayName
  const goalType = VALID_GOAL_TYPES.has(body.goalType) ? body.goalType : 'custom'
  const weeklyWorkouts = Math.max(1, Math.min(7, Math.round(body.weeklyWorkouts ?? 3)))

  try {
    await prisma.$transaction(async (tx) => {
      // 1. Profile first — FK anchor for all subsequent writes inside this transaction.
      await tx.profile.upsert({
        where:  { id: user.id },
        create: {
          id:           user.id,
          displayName: suppliedName,
          fitnessLevel: body.fitnessLevel,
          weightKg:     body.weightKg   ?? null,
          heightCm:     body.heightCm   ?? null,
        },
        update: {
          fitnessLevel: body.fitnessLevel,
          weightKg:     body.weightKg   ?? null,
          heightCm:     body.heightCm   ?? null,
          // Only overwrite displayName when the user explicitly provided one;
          // if empty, the OAuth callback's stored name (from Apple/Google) is preserved.
          ...(!apple ? { displayName } : {}),
        },
      })

      // The signup trigger may have created a blank row before the OAuth callback.
      if (apple && suppliedName) {
        await tx.profile.updateMany({
          where: { id: user.id, OR: [{ displayName: null }, { displayName: '' }] },
          data: { displayName: suppliedName },
        })
      }

      // 2. Goal and weekly target — FK-dependent on profile, safe to run in parallel
      //    since the profile write above is visible within this transaction.
      await Promise.all([
        tx.goal.create({
          data: {
            userId: user.id,
            type:   goalType as 'strength' | 'body_comp' | 'endurance' | 'habit' | 'custom' | 'event',
            title:  body.goalTitle.trim(),
            status: 'active',
          },
        }),

        tx.weeklyTarget.upsert({
          where:  { userId_targetType: { userId: user.id, targetType: 'workouts_per_week' } },
          create: { userId: user.id, targetType: 'workouts_per_week', targetValue: weeklyWorkouts },
          update: { targetValue: weeklyWorkouts },
        }),
      ])

      // 3. Equipment profile (only if equipment selected)
      if (body.equipment?.length > 0) {
        await tx.equipmentProfile.create({
          data: {
            userId:   user.id,
            name:     'My gym',
            isActive: true,
            items: {
              create: body.equipment.map((eq) => ({
                equipment:        eq,
                availableWeights: Prisma.DbNull,
              })),
            },
          },
        })
      }
    })
  } catch {
    return Response.json({ error: 'Failed to save your profile. Please try again.' }, { status: 500 })
  }

  return Response.json({ ok: true })
}

// GET: check if current user has completed onboarding
export async function GET() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const profile = await prisma.profile.findUnique({
    where:  { id: user.id },
    select: { fitnessLevel: true, displayName: true },
  })

  const complete = !!profile?.fitnessLevel
  return Response.json({ complete })
}
