#if os(iOS)
import SwiftUI
import WidgetKit

// TARGETS: WorkoutWidget only

@main
struct WorkoutWidgetBundle: WidgetBundle {
    var body: some Widget {
        if #available(iOS 16.1, *) {
            WorkoutLiveActivityWidget()
        }
    }
}
#endif
