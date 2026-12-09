#if canImport(ActivityKit)
import AppIntents
import ActivityKit
import Foundation

// TARGETS: App, WorkoutWidget
// The intent runs in the main app process (or a background launch of it) so it
// can reach the network and immediately update the Live Activity.

@available(iOS 16.2, *)
struct CompleteSetIntent: AppIntent {
    static var title: LocalizedStringResource = "Complete Set"
    static var openAppWhenRun: Bool = false

    @Parameter(title: "Workout ID")
    var workoutId: String
    @Parameter(title: "Workout Exercise ID")
    var workoutExerciseId: String
    /// The DB UUID of the pending set. Must match currentSetId to prevent stale taps.
    @Parameter(title: "Expected Set ID")
    var expectedSetId: String
    @Parameter(title: "Actual Reps")
    var actualReps: Int
    @Parameter(title: "Actual Weight Kg")
    var actualWeightKg: Double
    @Parameter(title: "Actual Duration Seconds")
    var actualDurationSeconds: Int
    @Parameter(title: "Rest Seconds")
    var restSeconds: Int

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
            return .result()
        }

        guard let url = URL(string: "\(WorkoutActivityConstants.apiBaseURL)/api/live-activity/complete-set") else {
            return .result()
        }

        var body: [String: Any] = [
            "workoutId":         workoutId,
            "workoutExerciseId": workoutExerciseId,
            "expectedSetId":     expectedSetId,
            "restSeconds":       restSeconds,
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
                // Persist rest deadline so the app can sync when it comes to foreground
                if let restEndsAt = stateDict["restEndsAt"] as? Double {
                    store?.set(restEndsAt, forKey: WorkoutActivityConstants.restEndsAtKey)
                    store?.set(workoutId, forKey: WorkoutActivityConstants.restWorkoutIdKey)
                }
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
            exerciseName:          json["exerciseName"]          as? String ?? "",
            setNumber:             json["setNumber"]             as? Int    ?? 1,
            totalSets:             json["totalSets"]             as? Int    ?? 1,
            prescribedDisplay:     json["prescribedDisplay"]     as? String ?? "",
            logDescription:        json["logDescription"]        as? String ?? "",
            workoutExerciseId:     json["workoutExerciseId"]     as? String ?? "",
            currentSetId:          json["currentSetId"]          as? String ?? "",
            hasSpecificTarget:     json["hasSpecificTarget"]     as? Bool   ?? false,
            actualReps:            json["actualReps"]            as? Int    ?? 0,
            actualWeightKg:        json["actualWeightKg"]        as? Double ?? 0,
            actualDurationSeconds: json["actualDurationSeconds"] as? Int    ?? 0,
            restSeconds:           json["restSeconds"]           as? Int    ?? 90,
            restEndsAt:            restEndsAt,
            isResting:             json["isResting"]             as? Bool   ?? false,
            isFinished:            json["isFinished"]            as? Bool   ?? false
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

enum WorkoutActivityConstants {
    static let appGroup          = "group.com.involved.app"
    static let tokenKey          = "workoutLiveActivityAuthToken"
    static let restEndsAtKey     = "workoutLiveActivityRestEndsAt"    // Unix seconds (Double)
    static let restWorkoutIdKey  = "workoutLiveActivityRestWorkoutId"
    // Debug builds point at the PR preview so the native intent hits the same
    // API version as the web app loaded in the WebView. Release builds always
    // use production. Update the DEBUG URL after the Vercel preview deploys.
    #if DEBUG
    static let apiBaseURL        = "https://involvedfit-git-feat-workout-live-activi-castillojerry801-boops-projects.vercel.app"
    #else
    static let apiBaseURL        = "https://www.involvedfit.com"
    #endif
}
#endif
