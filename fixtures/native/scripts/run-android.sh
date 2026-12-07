#!/usr/bin/env bash
# Live Android scan of the fixture app (packages/runner/test/native.integration.test.ts).
#
# .github/workflows/native.yml runs this inside reactivecircus/android-emulator-runner, which runs
# each line of its `script` input as a separate shell command, so everything that needs the
# emulator lives in this one script. You can run it yourself too, with an emulator running,
# Appium 3 and its uiautomator2 driver installed, and the release APK built
# (see fixtures/native/README.md):
#
#   fixtures/native/scripts/run-android.sh [path to app-release.apk]
#
# The APK defaults to $FIXTURE_APK, then to the assembleRelease output. The JSON report and the
# Appium log are written to native-results/ at the repo root.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$here/../../.." && pwd)"
# shellcheck source=appium.sh
. "$here/appium.sh"

default_apk="$root/fixtures/native/app/android/app/build/outputs/apk/release/app-release.apk"
apk="${1:-${FIXTURE_APK:-$default_apk}}"
results="$root/native-results"

# adb runs from the test process too (it sets the system text size).
if [ -n "${ANDROID_HOME:-}" ]; then
  export PATH="$ANDROID_HOME/platform-tools:$PATH"
fi

if [ ! -f "$apk" ]; then
  echo "No fixture APK at $apk. Build it with ./gradlew assembleRelease (see fixtures/native/README.md)." >&2
  exit 1
fi

cd "$root"
mkdir -p "$results"
rm -f "$results/android.json"

adb wait-for-device
adb install -r "$apk"
serial="$(adb get-serialno)"
echo "Installed $apk on $serial"

trap stop_appium EXIT
start_appium "$results/appium-android.log"

# --skip-nx-cache: the environment below is not a cache input, so never reuse an earlier run.
CLEAR_A11Y_NATIVE=android \
  CLEAR_A11Y_NATIVE_APP="$apk" \
  CLEAR_A11Y_NATIVE_DEVICE="$serial" \
  CLEAR_A11Y_APPIUM_URL="$APPIUM_URL" \
  pnpm nx run @clear-a11y/runner:test-integration --skip-nx-cache -- \
  test/native.integration.test.ts

# The test writes its report only when the scan ran: fail if it was skipped.
if [ ! -f "$results/android.json" ]; then
  echo "native-results/android.json is missing: the live scan was skipped." >&2
  exit 1
fi
