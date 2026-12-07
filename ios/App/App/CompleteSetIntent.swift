import AppIntents
import ActivityKit
import Foundation

// TARGETS: App, WorkoutWidget
// Add this file to both the "App" and "WorkoutWidget" targets in Xcode.
// The intent runs in the main app process (or a background launch of it) so it
// can reach the network and immediately update the Live Activity.

@available(iOS 16.2, *)
struct CompleteSetIntent: AppIntent {
    static var title: LocalizedStringResource = "Complete Set"
    // Don't bring the app to foreground; resolve silently in background.
    static var openAppWhenRun: Bool = false

    // All parameters are bound from ContentState at render time — the user
    // never edits them.  They identify exactly which set to complete and what
    // values to record, preventing stale double-taps.

    @Parameter(title: "Workout ID")
    var workoutId: String
    @Parameter(title: "Workout Exercise ID")
    var workoutExerciseId: String
    @Parameter(title: "Expected Set ID")
    var expectedSetId: String       // guards against stale / double taps
    @Parameter(title: "Actual Reps")
    var actualReps: Int             // 0 for duration-only exercises
    @Parameter(title: "Actual Weight Kg")
    var actualWeightKg: Double      // 0 when weightless
    @Parameter(title: "Actual Duration Seconds")
    var actualDurationSeconds: Int  // 0 for rep-only exercises
    @Parameter(title: "Rest Seconds")
    var restSeconds: Int

    // ── Required no-arg init for AppIntents ───────────────────────────────────

    init() {
        workoutId = ""
        workoutExerciseId = ""
        expectedSetId = ""
        actualReps = 0
        actualWeightKg = 0
        actualDurationSeconds = 0
        restSeconds = 90
    }

    // ── Perform ───────────────────────────────────────────────────────────────

    func perform() async throws -> some IntentResult {
        guard !expectedSetId.isEmpty else { return .result() }

        let store = UserDefaults(suiteName: WorkoutActivityConstants.appGroup)
        guard let token = store?.string(forKey: WorkoutActivityConstants.tokenKey),
              !token.isEmpty else {
            // No token stored — silently do nothing; user must open app.
            return .result()
        }

        guard let url = URL(string: "\(WorkoutActivityConstants.apiBaseURL)/api/live-activity/complete-set") else {
            return .result()
        }

        var body: [String: Any] = [
            "workoutId":          workoutId,
            "workoutExerciseId":  workoutExerciseId,
            "expectedSetId":      expectedSetId,
            "restSeconds":        restSeconds,
        ]
        if actualReps > 0            { body["actualReps"]            = actualReps }
        if actualWeightKg > 0        { body["actualWeightKg"]        = actualWeightKg }
        if actualDurationSeconds > 0 { body["actualDurationSeconds"] = actualDurationSeconds }

        var request = URLRequest(url: url, timeoutInterval: 15)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.httpBody = try? JSONSerialization.data(withJSONObject: body)

        do {
            let (data, response) = try await URLSession.shared.data(for: request)
            guard let http = response as? HTTPURLResponse,
                  (http.statusCode == 200 || http.statusCode == 201) else {
                return .result()
            }

            if let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
               let stateDict = json["activityState"] as? [String: Any] {
                await updateLiveActivity(json: stateDict)
            }
        } catch {
            // Network error — keep existing Live Activity state.
        }

        return .result()
    }

    // ── Live Activity update ──────────────────────────────────────────────────

    @MainActor
    private func updateLiveActivity(json: [String: Any]) async {
        guard #available(iOS 16.1, *) else { return }

        let restEndsAt: Date? = {
            guard let ts = json["restEndsAt"] as? Double, ts > 0 else { return nil }
            return Date(timeIntervalSince1970: ts)
        }()

        let newState = WorkoutActivityAttributes.ContentState(
            exerciseName:         json["exerciseName"]         as? String ?? "",
            setNumber:            json["setNumber"]            as? Int    ?? 1,
            totalSets:            json["totalSets"]            as? Int    ?? 1,
            prescribedDisplay:    json["prescribedDisplay"]    as? String ?? "",
            workoutExerciseId:    json["workoutExerciseId"]    as? String ?? "",
            currentSetId:         json["currentSetId"]         as? String ?? "",
            actualReps:           json["actualReps"]           as? Int    ?? 0,
            actualWeightKg:       json["actualWeightKg"]       as? Double ?? 0,
            actualDurationSeconds: json["actualDurationSeconds"] as? Int  ?? 0,
            restSeconds:          json["restSeconds"]          as? Int    ?? 90,
            nextExerciseName:     json["nextExerciseName"]     as? String ?? "",
            nextSetLabel:         json["nextSetLabel"]         as? String ?? "",
            restEndsAt:           restEndsAt,
            isResting:            json["isResting"]            as? Bool   ?? false,
            isFinished:           json["isFinished"]           as? Bool   ?? false
        )

        for activity in Activity<WorkoutActivityAttributes>.activities
        where activity.attributes.workoutId == workoutId {
            await activity.update(
                ActivityContent(state: newState, staleDate: nil)
            )
        }
    }
}

// ── Shared constants ──────────────────────────────────────────────────────────
// Defined here so both the plugin and the intent use the same values.

enum WorkoutActivityConstants {
    static let appGroup   = "group.com.involved.app"
    static let tokenKey   = "workoutLiveActivityAuthToken"
    static let apiBaseURL = "https://www.involvedfit.com"
}
