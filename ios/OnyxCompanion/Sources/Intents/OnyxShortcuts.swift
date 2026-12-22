import AppIntents

struct OnyxShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
            AppShortcut(
                intent: OpenItemIntent(),
                phrases: [
                    "Open \(\.$target) in \(.applicationName)",
                    "Find \(\.$target) in \(.applicationName)",
                    "Show \(\.$target) in \(.applicationName)",
                    "Abre \(\.$target) en \(.applicationName)",
                    "Busca \(\.$target) en \(.applicationName)",
                    "Muestra \(\.$target) en \(.applicationName)"
                ],
                shortTitle: "Open Item",
                systemImageName: "cube.box"
            )
            AppShortcut(
                intent: OpenViewIntent(),
                phrases: [
                    "Open \(\.$view) in \(.applicationName)",
                    "Show \(\.$view) in \(.applicationName)",
                    "Go to \(\.$view) in \(.applicationName)",
                    "Abre \(\.$view) en \(.applicationName)",
                    "Muestra \(\.$view) en \(.applicationName)",
                    "Ir a \(\.$view) en \(.applicationName)"
                ],
                shortTitle: "Open View",
                systemImageName: "square.grid.2x2"
            )
            AppShortcut(
                intent: OpenCrateIntent(),
                phrases: [
                    "Open crate in \(.applicationName)",
                    "Find crate in \(.applicationName)",
                    "Abre caja en \(.applicationName)",
                    "Busca caja en \(.applicationName)"
                ],
                shortTitle: "Open Crate",
                systemImageName: "shippingbox"
            )
    }
}
