import ActivityKit
import Foundation

// TARGETS: App, WorkoutWidget
// Add this file to both the "App" and "WorkoutWidget" targets in Xcode.

@available(iOS 16.1, *)
struct WorkoutActivityAttributes: ActivityAttributes {

    // ── Static attrs (set at start, immutable) ────────────────────────────────

    var workoutId: String
    var workoutTitle: String

    // ── Dynamic content state ─────────────────────────────────────────────────

    struct ContentState: Codable, Hashable {

        // Current set display
        var exerciseName: String
        var setNumber: Int
        var totalSets: Int
        var prescribedDisplay: String  // "8–12 reps · 60 kg"  or  "30 sec"

        // Values bound into CompleteSetIntent at render time
        var workoutExerciseId: String
        // Empty string means no DB record yet — render an "Open app" deep-link
        // button instead of the Complete Set intent button.
        var currentSetId: String
        var actualReps: Int            // prescribed lower-bound reps (0 for duration)
        var actualWeightKg: Double     // prescribed weight (0 when weightless)
        var actualDurationSeconds: Int // prescribed duration (0 for reps)
        var restSeconds: Int           // exercise rest setting

        // "Up next" copy shown while resting
        var nextExerciseName: String   // "" when this is the last set of the workout
        var nextSetLabel: String       // "Set 3 of 3" or ""

        // Rest timer — nil when not resting
        var restEndsAt: Date?

        // Phase
        var isResting: Bool
        var isFinished: Bool
    }
}
