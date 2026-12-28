import AppIntents

struct OnyxShortcuts: AppShortcutsProvider {
    static var shortcutTileColor: ShortcutTileColor { .navy }

    @AppShortcutsBuilder
    static var appShortcuts: [AppShortcut] {
            AppShortcut(
                intent: OpenItemIntent(),
                phrases: [
                    "Open \(\.$target) in \(.applicationName)",
                    "Find \(\.$target) in \(.applicationName)",
                    "Show \(\.$target) in \(.applicationName)"
                ],
                shortTitle: "Open Item",
                systemImageName: "cube.box"
            )
            AppShortcut(
                intent: OpenViewIntent(),
                phrases: [
                    "Open \(\.$view) in \(.applicationName)",
                    "Show \(\.$view) in \(.applicationName)",
                    "Go to \(\.$view) in \(.applicationName)"
                ],
                shortTitle: "Open View",
                systemImageName: "square.grid.2x2"
            )
            AppShortcut(
                intent: AddItemIntent(),
                phrases: [
                    "Add item in \(.applicationName)",
                    "New item in \(.applicationName)"
                ],
                shortTitle: "Add Item",
                systemImageName: "plus.square"
            )
            AppShortcut(
                intent: OpenCrateIntent(),
                phrases: [
                    "Open crate in \(.applicationName)",
                    "Find crate in \(.applicationName)"
                ],
                shortTitle: "Open Crate",
                systemImageName: "shippingbox"
            )
            AppShortcut(
                intent: LookupItemIntent(),
                phrases: [
                    "What is \(\.$item) in \(.applicationName)",
                    "Look up \(\.$item) in \(.applicationName)"
                ],
                shortTitle: "Look Up Item",
                systemImageName: "magnifyingglass"
            )
            AppShortcut(
                intent: ItemStatusIntent(),
                phrases: [
                    "Status of \(\.$item) in \(.applicationName)"
                ],
                shortTitle: "Item Status",
                systemImageName: "checkmark.seal"
            )
            AppShortcut(
                intent: CountByStatusIntent(),
                phrases: [
                    "How many items in \(.applicationName)",
                    "Count items in \(.applicationName)"
                ],
                shortTitle: "Count Items",
                systemImageName: "number"
            )
            AppShortcut(
                intent: LatestItemsIntent(),
                phrases: [
                    "Latest items in \(.applicationName)",
                    "What is new in \(.applicationName)"
                ],
                shortTitle: "Latest Items",
                systemImageName: "clock"
            )
            AppShortcut(
                intent: SearchInventoryIntent(),
                phrases: [
                    "Search inventory in \(.applicationName)",
                    "Find items in \(.applicationName)"
                ],
                shortTitle: "Search Inventory",
                systemImageName: "text.magnifyingglass"
            )
            AppShortcut(
                intent: AskOnyxCloudIntent(),
                phrases: [
                    "Ask \(.applicationName)",
                    "Ask cloud inventory in \(.applicationName)"
                ],
                shortTitle: "Ask Onyx",
                systemImageName: "waveform.and.magnifyingglass"
            )
    }
}
