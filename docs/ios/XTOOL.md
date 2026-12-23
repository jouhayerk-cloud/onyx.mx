# Building OnyxCompanion locally with xtool (WSL Ubuntu 24.04)

`xtool` builds and installs the main `OnyxCompanion` app target directly from WSL Ubuntu 24.04 onto a USB-attached iPhone.

## 1. Install WSL dependencies

Install the Swift 6.4 runtime/toolchain prerequisites and iOS USB device utilities in Ubuntu 24.04:

```bash
sudo apt-get update
sudo apt-get install -y \
  unzip zip gnupg2 \
  libc6-dev libcurl4-openssl-dev libgcc-13-dev libpython3-dev \
  libstdc++-13-dev libxml2-dev libncurses-dev libz3-dev \
  pkg-config zlib1g-dev \
  usbmuxd libimobiledevice-utils
```

## 2. Install Swift 6.4 via swiftly

Install `swiftly` (the Swift toolchain manager) and install Swift 6.4:

```bash
swiftly install 6.4
swiftly use 6.4
swift --version
```

If `swiftly` is not installed yet, follow the official Linux installer from `swift.org/install` before running `swiftly install 6.4`.

## 3. Download Xcode 27.1 and run xtool setup

1. Sign in at `developer.apple.com` in a browser and download the **Xcode 27.1 `.xip`** archive into Windows or WSL.
2. Install `xtool` and run setup against the downloaded `.xip` to generate the `darwin` Swift SDK:

```bash
xtool setup /path/to/Xcode_27.1.xip
```

3. Confirm the Darwin SDK is registered:

```bash
swift sdk list
```

The output must include `darwin`.

## 4. Attach the iPhone to WSL via usbipd-win

Connect the iPhone over USB, then open an **Administrator PowerShell** on Windows:

```powershell
usbipd list
usbipd bind --busid <BUSID>
usbipd attach --wsl --busid <BUSID>
```

Back in WSL, confirm `usbmuxd` is running and the device is visible:

```bash
sudo usbmuxd -f -v
# or in another shell:
idevice_id -l
```

Trust the computer on the iPhone if prompted.

## 5. Build, install, and run

From `ios/OnyxCompanion`:

```bash
cd ios/OnyxCompanion
xtool dev
```

To produce an `.ipa` package without running directly:

```bash
cd ios/OnyxCompanion
xtool dev build --ipa
```

Notes:
- Free Apple developer accounts receive a prefixed bundle identifier (`XTL-xxxx.com.onyx.companion`).
- App Groups (`group.com.onyx.companion` in `Resources/OnyxCompanion.xtool.entitlements`) on a free team and binary xcframeworks (`LiteRTLM`) should be verified on the target device.

## Limitations (what xtool cannot build)

- **WidgetKit extension (`OnyxWidget`)**: `xtool` cannot build WidgetKit extensions yet (xtool issue #313: produces an empty `.appex` or crashes). `Package.swift` intentionally includes only `Sources` and `Shared`.
- **Asset catalogs**: `.xcassets` compilation is not supported on Linux.

## CI and XcodeGen compatibility

- The full app **with** `OnyxWidget` still builds on GitHub Actions (`macos-15` in `.github/workflows/ios-companion.yml`) from `ios/OnyxCompanion/project.yml`.
- Keep running `xcodegen generate` in CI. `xcodegen` reads `project.yml` and ignores `Package.swift`, so keeping `Package.swift` next to `project.yml` does not affect the CI build.
