#if os(iOS)
import SwiftUI
import WidgetKit
import ActivityKit

// TARGETS: WorkoutWidget only

// ── Layout constants ──────────────────────────────────────────────────────────

private let brandBlue  = Color(red: 0.22, green: 0.49, blue: 0.98)
private let mutedGray  = Color(white: 0.55)

// ── Lock Screen Live Activity ─────────────────────────────────────────────────

@available(iOS 16.1, *)
struct WorkoutLockScreenView: View {
    let context: ActivityViewContext<WorkoutActivityAttributes>
    private var state: WorkoutActivityAttributes.ContentState { context.state }

    var body: some View {
        if state.isFinished {
            finishedView
        } else if state.isResting {
            restingView
        } else {
            activeSetView
        }
    }

    // ── Finished ──────────────────────────────────────────────────────────────

    private var finishedView: some View {
        HStack(spacing: 12) {
            Image(systemName: "checkmark.circle.fill")
                .foregroundStyle(brandBlue)
                .font(.system(size: 28, weight: .semibold))
            VStack(alignment: .leading, spacing: 2) {
                Text(context.attributes.workoutTitle)
                    .font(.headline)
                    .lineLimit(1)
                Text("Workout complete")
                    .font(.subheadline)
                    .foregroundStyle(mutedGray)
            }
            Spacer()
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
    }

    // ── Resting ───────────────────────────────────────────────────────────────
    //
    // During rest, exerciseName / setNumber / totalSets describe the NEXT SET.
    // When restEndsAt is in the past (rest expired), the action button is shown
    // immediately — no live update from the app is required.

    private var restingView: some View {
        let expired = state.restEndsAt.map { $0 <= Date() } ?? true

        return HStack(spacing: 12) {
            if expired {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Ready for next set")
                        .font(.headline)
                    if !state.exerciseName.isEmpty {
                        Text("\(state.exerciseName) · Set \(state.setNumber) of \(state.totalSets)")
                            .font(.caption)
                            .foregroundStyle(mutedGray)
                            .lineLimit(1)
                    }
                }
            } else {
                restTimerBadge
                VStack(alignment: .leading, spacing: 2) {
                    Text("Up next")
                        .font(.caption)
                        .foregroundStyle(mutedGray)
                    if state.exerciseName.isEmpty {
                        Text("Last set done")
                            .font(.headline)
                    } else {
                        Text("\(state.exerciseName) · Set \(state.setNumber) of \(state.totalSets)")
                            .font(.headline)
                            .lineLimit(1)
                    }
                }
            }
            Spacer()
            actionButton
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
    }

    private var restTimerBadge: some View {
        Group {
            if let endsAt = state.restEndsAt, endsAt > Date() {
                Text(timerInterval: Date()...endsAt, countsDown: true)
                    .monospacedDigit()
                    .font(.system(size: 32, weight: .bold, design: .rounded))
                    .foregroundStyle(brandBlue)
                    .frame(width: 72, alignment: .center)
            } else {
                Text("Ready")
                    .font(.system(size: 20, weight: .bold))
                    .foregroundStyle(brandBlue)
                    .frame(width: 72, alignment: .center)
            }
        }
    }

    // ── Active set ────────────────────────────────────────────────────────────

    private var activeSetView: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 3) {
                Text(state.exerciseName)
                    .font(.headline)
                    .lineLimit(1)
                Text("Set \(state.setNumber) of \(state.totalSets)")
                    .font(.subheadline)
                    .foregroundStyle(mutedGray)
                if !state.prescribedDisplay.isEmpty {
                    Text(state.prescribedDisplay)
                        .font(.caption)
                        .foregroundStyle(mutedGray)
                }
            }
            Spacer()
            actionButton
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 10)
    }

    // ── Action button ─────────────────────────────────────────────────────────
    //
    // Interactive button (Button(intent:)) requires iOS 17.
    // Earlier iOS 16.x Live Activities get an "Open App" link.

    @ViewBuilder
    private var actionButton: some View {
        let canAct = state.hasSpecificTarget && !state.currentSetId.isEmpty

        if canAct, #available(iOS 17.0, *) {
            let intent = makeIntent()
            Button(intent: intent) {
                actionLabel
            }
            .tint(brandBlue)
        } else {
            openAppLink
        }
    }

    private var actionLabel: some View {
        let label = state.logDescription.isEmpty
            ? "Log set"
            : "Log \(state.logDescription)"
        return Text(label)
            .font(.system(size: 14, weight: .semibold))
            .padding(.horizontal, 12)
            .padding(.vertical, 7)
            .background(state.hasSpecificTarget && !state.currentSetId.isEmpty
                        ? brandBlue : Color.secondary.opacity(0.2))
            .foregroundStyle(.white)
            .clipShape(Capsule())
    }

    private var openAppLink: some View {
        Link(destination: URL(string: "com.involved.app://workout/\(context.attributes.workoutId)")!) {
            Text(state.isResting ? "Open App" : "Open App")
                .font(.system(size: 14, weight: .semibold))
                .padding(.horizontal, 12)
                .padding(.vertical, 7)
                .background(Color.secondary.opacity(0.2))
                .foregroundStyle(Color.primary)
                .clipShape(Capsule())
        }
    }

    @available(iOS 16.2, *)
    private func makeIntent() -> CompleteSetIntent {
        var intent = CompleteSetIntent()
        intent.workoutId             = context.attributes.workoutId
        intent.workoutExerciseId     = state.workoutExerciseId
        intent.expectedSetId         = state.currentSetId
        intent.actualReps            = state.actualReps
        intent.actualWeightKg        = state.actualWeightKg
        intent.actualDurationSeconds = state.actualDurationSeconds
        intent.restSeconds           = state.restSeconds
        return intent
    }
}

// ── Dynamic Island ────────────────────────────────────────────────────────────

@available(iOS 16.1, *)
struct WorkoutDynamicIslandExpandedView: View {
    let context: ActivityViewContext<WorkoutActivityAttributes>
    private var state: WorkoutActivityAttributes.ContentState { context.state }

    var body: some View {
        let expired = state.restEndsAt.map { $0 <= Date() } ?? true

        if state.isResting, let endsAt = state.restEndsAt, !expired {
            HStack {
                Text(timerInterval: Date()...endsAt, countsDown: true)
                    .monospacedDigit()
                    .font(.system(size: 24, weight: .bold))
                    .foregroundStyle(brandBlue)
                Spacer()
                VStack(alignment: .trailing) {
                    Text("Up next")
                        .font(.caption2).foregroundStyle(mutedGray)
                    if !state.exerciseName.isEmpty {
                        Text(state.exerciseName)
                            .font(.caption).bold().lineLimit(1)
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
        } else {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text(state.exerciseName)
                        .font(.subheadline).bold().lineLimit(1)
                    Text("Set \(state.setNumber) of \(state.totalSets)")
                        .font(.caption2).foregroundStyle(mutedGray)
                }
                Spacer()
                Text(state.prescribedDisplay)
                    .font(.caption).foregroundStyle(mutedGray)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 8)
        }
    }
}

// ── Widget configuration ──────────────────────────────────────────────────────

@available(iOS 16.1, *)
struct WorkoutLiveActivityWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: WorkoutActivityAttributes.self) { context in
            WorkoutLockScreenView(context: context)
                .activityBackgroundTint(Color.black.opacity(0.6))
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    WorkoutDynamicIslandExpandedView(context: context)
                }
            } compactLeading: {
                Image(systemName: "dumbbell.fill")
                    .foregroundStyle(brandBlue)
                    .font(.caption)
            } compactTrailing: {
                let state = context.state
                if state.isResting, let endsAt = state.restEndsAt, endsAt > Date() {
                    Text(timerInterval: Date()...endsAt, countsDown: true)
                        .monospacedDigit()
                        .font(.caption2)
                        .foregroundStyle(brandBlue)
                        .frame(width: 36)
                } else {
                    Text("\(state.setNumber)/\(state.totalSets)")
                        .font(.caption2.bold())
                }
            } minimal: {
                Image(systemName: "dumbbell.fill")
                    .foregroundStyle(brandBlue)
                    .font(.caption2)
            }
        }
    }
}
#endif
