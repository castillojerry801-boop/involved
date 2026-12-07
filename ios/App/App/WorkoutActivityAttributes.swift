#if canImport(ActivityKit)
import ActivityKit
import Foundation

// TARGETS: App, WorkoutWidget
// Add this file to both targets in Xcode.

@available(iOS 16.1, *)
struct WorkoutActivityAttributes: ActivityAttributes {

    // ── Static attrs (set at start, immutable) ────────────────────────────────

    var workoutId: String
    var workoutTitle: String

    // ── Dynamic content state ─────────────────────────────────────────────────
    //
    // Key invariant: ALL action fields (workoutExerciseId, currentSetId, actualReps…)
    // ALWAYS describe the PENDING next set, regardless of isResting.
    //
    // When isResting = false: "pending" = the current uncompleted set.
    // When isResting = true:  "pending" = the upcoming set after rest ends.
    //
    // This lets the action button stay visible and correct throughout rest
    // without requiring a push update when rest expires.

    struct ContentState: Codable, Hashable {

        // ── Display ───────────────────────────────────────────────────────────
        var exerciseName: String
        var setNumber: Int
        var totalSets: Int
        /// Target prescription: "8–12 reps · 60 kg" or "30 sec"
        var prescribedDisplay: String
        /// What one tap will record: "10 × 60 kg", "30 s", "8 reps".
        /// Empty when hasSpecificTarget = false.
        var logDescription: String

        // ── Intent parameters ─────────────────────────────────────────────────
        var workoutExerciseId: String
        /// Empty string → no DB record yet → show "Open App" instead of intent button.
        var currentSetId: String
        /// false when target is a range or absent → show "Open App".
        var hasSpecificTarget: Bool
        var actualReps: Int
        var actualWeightKg: Double
        var actualDurationSeconds: Int
        var restSeconds: Int

        // ── Rest ──────────────────────────────────────────────────────────────
        /// Wall-clock deadline matching the in-app rest timer.
        var restEndsAt: Date?
        var isResting: Bool
        var isFinished: Bool
    }
}
#endif
