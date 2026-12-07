import { Capacitor, registerPlugin } from '@capacitor/core'

export interface LiveActivityState {
  workoutId: string
  workoutTitle: string
  exerciseName: string
  setNumber: number
  totalSets: number
  prescribedDisplay: string
  workoutExerciseId: string
  currentSetId: string
  actualReps: number
  actualWeightKg: number
  actualDurationSeconds: number
  restSeconds: number
  nextExerciseName: string
  nextSetLabel: string
  restEndsAt?: number    // ms since epoch (matches JS Date.getTime())
  isResting: boolean
  isFinished: boolean
}

interface WorkoutLiveActivityPlugin {
  isSupported(): Promise<{ supported: boolean }>
  storeToken(opts: { token: string }): Promise<void>
  startActivity(opts: LiveActivityState): Promise<{ activityId: string }>
  updateActivity(opts: LiveActivityState): Promise<void>
  endActivity(opts: Partial<LiveActivityState> & { workoutId: string }): Promise<void>
}

const WorkoutLiveActivity = registerPlugin<WorkoutLiveActivityPlugin>('WorkoutLiveActivity', {
  // Web no-op implementation for browsers / non-iOS devices
  web: () => ({
    isSupported:   async () => ({ supported: false }),
    storeToken:    async () => {},
    startActivity: async () => ({ activityId: '' }),
    updateActivity: async () => {},
    endActivity:   async () => {},
  }),
})

export function isLiveActivityCapable(): boolean {
  return Capacitor.getPlatform() === 'ios'
}

export async function isLiveActivityEnabled(): Promise<boolean> {
  if (!isLiveActivityCapable()) return false
  try {
    const { supported } = await WorkoutLiveActivity.isSupported()
    return supported
  } catch {
    return false
  }
}

export async function storeLiveActivityToken(token: string): Promise<void> {
  if (!isLiveActivityCapable()) return
  try {
    await WorkoutLiveActivity.storeToken({ token })
  } catch {
    // Non-fatal
  }
}

export async function startLiveActivity(state: LiveActivityState): Promise<string> {
  try {
    const { activityId } = await WorkoutLiveActivity.startActivity(state)
    return activityId
  } catch {
    return ''
  }
}

export async function updateLiveActivity(state: LiveActivityState): Promise<void> {
  try {
    await WorkoutLiveActivity.updateActivity(state)
  } catch {
    // Non-fatal
  }
}

export async function endLiveActivity(workoutId: string, finalState?: Partial<LiveActivityState>): Promise<void> {
  try {
    await WorkoutLiveActivity.endActivity({ workoutId, ...finalState })
  } catch {
    // Non-fatal
  }
}
