import SwiftUI

/// Full-screen boot animation driven by the Living Onyx stone-cycling cube logo.
struct OnyxBootSplashView: View {
    let isPageLoaded: Bool
    let onFinished: () -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var logoMap: LivingOnyxLogoMap?
    @State private var startDate = Date()
    @State private var appeared = false
    @State private var dismissing = false
    @State private var minDurationReached = false
    @State private var forceTimeoutReached = false
    @State private var didFinish = false

    private let backdrop = Color(red: 0.04, green: 0.05, blue: 0.06)
    private let aquaGlow = Color(red: 0.60, green: 0.82, blue: 0.72)
    private let goldGlow = Color(red: 0.69, green: 0.55, blue: 0.25)

    var body: some View {
        ZStack {
            backdrop.ignoresSafeArea()

            // Subtle breathing Color Aqua + gold aura behind the slab
            RadialGradient(
                colors: [
                    aquaGlow.opacity(appeared ? 0.16 : 0.02),
                    goldGlow.opacity(appeared ? 0.09 : 0.0),
                    Color.clear,
                ],
                center: .center,
                startRadius: 14,
                endRadius: 210
            )
            .ignoresSafeArea()
            .scaleEffect(appeared ? 1.04 : 0.82)
            .animation(.easeOut(duration: 0.9), value: appeared)

            VStack(spacing: 20) {
                logoContent
                    .frame(width: 144, height: 159)
                    .shadow(color: aquaGlow.opacity(0.22), radius: 24, x: 0, y: 10)

                VStack(spacing: 9) {
                    Text("ONYX")
                        .font(.system(size: 16, weight: .semibold, design: .default))
                        .tracking(7.5)
                        .foregroundStyle(Color.white.opacity(0.92))

                    Capsule()
                        .fill(
                            LinearGradient(
                                colors: [aquaGlow.opacity(0.2), goldGlow.opacity(0.75), aquaGlow.opacity(0.6)],
                                startPoint: .leading,
                                endPoint: .trailing
                            )
                        )
                        .frame(width: appeared ? 62 : 12, height: 2)
                        .animation(.easeOut(duration: 0.8), value: appeared)
                }
            }
            .scaleEffect(dismissing ? 1.06 : (appeared ? 1.0 : 0.86))
            .opacity(dismissing ? 0.0 : (appeared ? 1.0 : 0.0))
        }
        .allowsHitTesting(!dismissing)
        .onAppear {
            startDate = Date()
            withAnimation(.spring(response: 0.65, dampingFraction: 0.82)) {
                appeared = true
            }
            Task.detached(priority: .userInitiated) {
                let baked = LivingOnyxLogoMap.bake()
                await MainActor.run {
                    self.logoMap = baked
                }
            }
            Task { @MainActor in
                try? await Task.sleep(nanoseconds: 1_150_000_000)
                minDurationReached = true
                attemptDismissIfReady()
            }
            Task { @MainActor in
                try? await Task.sleep(nanoseconds: 3_800_000_000)
                forceTimeoutReached = true
                attemptDismissIfReady()
            }
        }
        .onChange(of: isPageLoaded) { _, loaded in
            if loaded {
                attemptDismissIfReady()
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Loading Onyx Companion")
    }

    @ViewBuilder
    private var logoContent: some View {
        if let logoMap {
            if reduceMotion {
                if let cgImage = logoMap.renderFrame(elapsed: 0) {
                    Image(decorative: cgImage, scale: 1.0)
                        .resizable()
                        .interpolation(.medium)
                        .scaledToFit()
                }
            } else {
                TimelineView(.animation(minimumInterval: 1.0 / 30.0)) { context in
                    let elapsed = max(0, context.date.timeIntervalSince(startDate))
                    if let cgImage = logoMap.renderFrame(elapsed: elapsed) {
                        Image(decorative: cgImage, scale: 1.0)
                            .resizable()
                            .interpolation(.medium)
                            .scaledToFit()
                    }
                }
            }
        } else {
            Image(systemName: "cube.fill")
                .resizable()
                .scaledToFit()
                .foregroundStyle(
                    LinearGradient(
                        colors: [aquaGlow.opacity(0.65), goldGlow.opacity(0.75)],
                        startPoint: .topLeading,
                        endPoint: .bottomTrailing
                    )
                )
                .padding(24)
        }
    }

    @MainActor
    private func attemptDismissIfReady() {
        guard !didFinish else { return }
        guard (minDurationReached && isPageLoaded) || forceTimeoutReached else { return }
        didFinish = true
        withAnimation(.easeOut(duration: 0.42)) {
            dismissing = true
        }
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 440_000_000)
            onFinished()
        }
    }
}
