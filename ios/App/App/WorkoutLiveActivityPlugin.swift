#if os(iOS)
import Foundation
import Capacitor
import ActivityKit

// TARGET: App only

@objc(WorkoutLiveActivityPlugin)
public class WorkoutLiveActivityPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WorkoutLiveActivityPlugin"
    public let jsName = "WorkoutLiveActivity"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isSupported",    returnType: "promise"),
        CAPPluginMethod(name: "storeToken",     returnType: "promise"),
        CAPPluginMethod(name: "getRestState",   returnType: "promise"),
        CAPPluginMethod(name: "startActivity",  returnType: "promise"),
        CAPPluginMethod(name: "updateActivity", returnType: "promise"),
        CAPPluginMethod(name: "endActivity",    returnType: "promise"),
    ]

    // ── isSupported ───────────────────────────────────────────────────────────

    @objc func isSupported(_ call: CAPPluginCall) {
        if #available(iOS 16.1, *) {
            call.resolve(["supported": ActivityAuthorizationInfo().areActivitiesEnabled])
        } else {
            call.resolve(["supported": false])
        }
    }

    // ── storeToken ────────────────────────────────────────────────────────────

    @objc func storeToken(_ call: CAPPluginCall) {
        guard let token = call.getString("token"), !token.isEmpty else {
            call.reject("token is required")
            return
        }
        let store = UserDefaults(suiteName: WorkoutActivityConstants.appGroup)
        store?.set(token, forKey: WorkoutActivityConstants.tokenKey)
        call.resolve()
    }

    // ── getRestState ──────────────────────────────────────────────────────────
    // Returns the rest deadline stored by CompleteSetIntent so the in-app timer
    // can sync to the same wall-clock deadline when the user reopens the app.

    @objc func getRestState(_ call: CAPPluginCall) {
        let store = UserDefaults(suiteName: WorkoutActivityConstants.appGroup)
        let restEndsAt  = store?.double(forKey: WorkoutActivityConstants.restEndsAtKey) ?? 0
        let workoutId   = store?.string(forKey: WorkoutActivityConstants.restWorkoutIdKey) ?? ""

        guard restEndsAt > 0, !workoutId.isEmpty else {
            call.resolve([:])
            return
        }
        call.resolve([
            "workoutId":  workoutId,
            "restEndsAt": restEndsAt * 1000,  // return as ms so JS can use Date.now() comparison
        ])
    }

    // ── startActivity ─────────────────────────────────────────────────────────

    @objc func startActivity(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else {
            call.resolve(["activityId": ""])
            return
        }
        guard ActivityAuthorizationInfo().areActivitiesEnabled else {
            call.resolve(["activityId": ""])
            return
        }

        guard let workoutId    = call.getString("workoutId"),
              let workoutTitle = call.getString("workoutTitle"),
              let state        = contentState(from: call) else {
            call.reject("Missing required parameters")
            return
        }

        for activity in Activity<WorkoutActivityAttributes>.activities {
            Task { await activity.end(nil, dismissalPolicy: .immediate) }
        }

        let attributes = WorkoutActivityAttributes(workoutId: workoutId, workoutTitle: workoutTitle)
        let content    = ActivityContent(state: state, staleDate: Date().addingTimeInterval(3600))

        do {
            let activity = try Activity.request(
                attributes: attributes,
                content: content,
                pushType: nil
            )
            call.resolve(["activityId": activity.id])
        } catch {
            call.reject("Could not start Live Activity: \(error.localizedDescription)")
        }
    }

    // ── updateActivity ────────────────────────────────────────────────────────

    @objc func updateActivity(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else { call.resolve(); return }
        guard let workoutId = call.getString("workoutId"),
              let state     = contentState(from: call) else {
            call.reject("Missing required parameters")
            return
        }

        let content = ActivityContent(state: state, staleDate: Date().addingTimeInterval(3600))
        for activity in Activity<WorkoutActivityAttributes>.activities
        where activity.attributes.workoutId == workoutId {
            Task { await activity.update(content) }
        }
        call.resolve()
    }

    // ── endActivity ───────────────────────────────────────────────────────────

    @objc func endActivity(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else { call.resolve(); return }
        let workoutId = call.getString("workoutId")

        let finalState: WorkoutActivityAttributes.ContentState? = workoutId != nil
            ? contentState(from: call)
            : nil

        let content = finalState.map {
            ActivityContent(state: $0, staleDate: Date().addingTimeInterval(60))
        }

        for activity in Activity<WorkoutActivityAttributes>.activities {
            if workoutId == nil || activity.attributes.workoutId == workoutId {
                Task { await activity.end(content, dismissalPolicy: .after(Date().addingTimeInterval(5))) }
            }
        }

        // Clear stored token and rest state
        let store = UserDefaults(suiteName: WorkoutActivityConstants.appGroup)
        store?.removeObject(forKey: WorkoutActivityConstants.tokenKey)
        store?.removeObject(forKey: WorkoutActivityConstants.restEndsAtKey)
        store?.removeObject(forKey: WorkoutActivityConstants.restWorkoutIdKey)
        call.resolve()
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    @available(iOS 16.2, *)
    private func contentState(from call: CAPPluginCall) -> WorkoutActivityAttributes.ContentState? {
        guard let exerciseName      = call.getString("exerciseName"),
              let prescribedDisplay = call.getString("prescribedDisplay"),
              let workoutExerciseId = call.getString("workoutExerciseId") else {
            return nil
        }

        let restEndsAt: Date? = {
            guard let ts = call.getDouble("restEndsAt"), ts > 0 else { return nil }
            return Date(timeIntervalSince1970: ts / 1000)   // JS sends ms
        }()

        return WorkoutActivityAttributes.ContentState(
            exerciseName:          exerciseName,
            setNumber:             call.getInt("setNumber")             ?? 1,
            totalSets:             call.getInt("totalSets")             ?? 1,
            prescribedDisplay:     prescribedDisplay,
            logDescription:        call.getString("logDescription")     ?? "",
            workoutExerciseId:     workoutExerciseId,
            currentSetId:          call.getString("currentSetId")       ?? "",
            hasSpecificTarget:     call.getBool("hasSpecificTarget")    ?? false,
            actualReps:            call.getInt("actualReps")            ?? 0,
            actualWeightKg:        call.getDouble("actualWeightKg")     ?? 0,
            actualDurationSeconds: call.getInt("actualDurationSeconds") ?? 0,
            restSeconds:           call.getInt("restSeconds")           ?? 90,
            restEndsAt:            restEndsAt,
            isResting:             call.getBool("isResting")            ?? false,
            isFinished:            call.getBool("isFinished")           ?? false
        )
    }
}
#endif
