#!/usr/bin/env bash
# Live iOS simulator scan of the fixture app (packages/runner/test/native.integration.test.ts).
#
# Run it on macOS after `npx expo prebuild --platform ios` (and `pod install` if prebuild skipped
# it), with Appium 3 and its xcuitest driver installed:
#
#   fixtures/native/scripts/run-ios.sh
#
# It creates an iPhone simulator on the newest installed iOS runtime (or uses $SIM_UDID), boots
# it, builds the app for it (or uses the .app in $FIXTURE_APP), installs it and runs the test.
# The JSON report and the Appium log are written to native-results/ at the repo root.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$here/../../.." && pwd)"
# shellcheck source=appium.sh
. "$here/appium.sh"

ios_dir="$root/fixtures/native/app/ios"
results="$root/native-results"

# --- Simulator -----------------------------------------------------------------------------------

# Appium finds the simulator by name (CLEAR_A11Y_NATIVE_DEVICE). Runners often have the same
# iPhone model on several iOS runtimes, so the script creates its own simulator with a name no
# other simulator has, on the newest runtime, unless $SIM_UDID names one to use.
udid="${SIM_UDID:-}"
if [ -z "$udid" ]; then
  pick="$(xcrun simctl list devices available --json | jq -r '
    [.devices | to_entries[]
      | select(.key | test("SimRuntime\\.iOS-[0-9]+(-[0-9]+)*$"))
      | { runtime: .key, v: (.key | sub(".*iOS-"; "") | split("-") | map(tonumber)), d: .value[] }
      | select(.d.name | startswith("iPhone"))]
    | sort_by(.v) | last | if . == null then empty else "\(.runtime) \(.d.deviceTypeIdentifier)" end')"
  if [ -z "$pick" ]; then
    echo "No available iPhone simulator. Install an iOS runtime in Xcode, or set SIM_UDID." >&2
    exit 1
  fi
  runtime="${pick%% *}"
  device_type="${pick#* }"
  sim_name="ClearA11Y Fixture iPhone"
  # Remove simulators left by an earlier run, so the name stays unique.
  xcrun simctl list devices --json | jq -r --arg name "$sim_name" '.devices[][] | select(.name == $name) | .udid' |
    while read -r old; do
      # A booted simulator cannot be deleted: shut it down first.
      xcrun simctl shutdown "$old" 2> /dev/null || true
      xcrun simctl delete "$old" || true
    done
  udid="$(xcrun simctl create "$sim_name" "$device_type" "$runtime")"
else
  sim_name="$(xcrun simctl list devices --json | jq -r --arg udid "$udid" '
    [.devices[][] | select(.udid == $udid) | .name] | first // empty')"
  if [ -z "$sim_name" ]; then
    echo "No simulator with UDID $udid." >&2
    exit 1
  fi
fi
echo "Using $sim_name ($udid)"

# `boot` fails when the simulator is already booted; bootstatus waits until it is ready either way.
xcrun simctl boot "$udid" 2> /dev/null || true
xcrun simctl bootstatus "$udid" -b

# --- Build ---------------------------------------------------------------------------------------

app="${FIXTURE_APP:-}"
# The test runs from the repo root: resolve a relative path from here first.
case "$app" in "" | /*) ;; *) app="$PWD/$app" ;; esac
if [ -z "$app" ]; then
  if [ ! -d "$ios_dir" ]; then
    echo "No iOS project at $ios_dir. Run: (cd fixtures/native/app && npx expo prebuild --platform ios)" >&2
    exit 1
  fi
  # Expo names the workspace and scheme after app.json's name without spaces or special
  # characters ("Clear A11Y Fixture" -> ClearA11YFixture), so read them from the project.
  workspace="$(find "$ios_dir" -maxdepth 1 -name '*.xcworkspace' -print -quit)"
  scheme_file="$(find "$ios_dir" -maxdepth 4 -path '*.xcodeproj/xcshareddata/xcschemes/*.xcscheme' \
    ! -path '*/Pods/*' -print -quit)"
  if [ -z "$workspace" ] || [ -z "$scheme_file" ]; then
    echo "No .xcworkspace or shared scheme in $ios_dir. Did pod install run?" >&2
    exit 1
  fi
  scheme="$(basename "$scheme_file" .xcscheme)"
  echo "Building scheme $scheme of $(basename "$workspace")"
  xcodebuild \
    -workspace "$workspace" \
    -scheme "$scheme" \
    -configuration Release \
    -sdk iphonesimulator \
    -destination "id=$udid" \
    -derivedDataPath "$ios_dir/build" \
    ONLY_ACTIVE_ARCH=YES \
    CODE_SIGNING_ALLOWED=NO \
    -quiet \
    build
  app="$(find "$ios_dir/build/Build/Products/Release-iphonesimulator" -maxdepth 1 -name '*.app' \
    -print -quit)"
fi
if [ -z "$app" ] || [ ! -d "$app" ]; then
  echo "No fixture .app found${app:+ at $app}." >&2
  exit 1
fi

xcrun simctl install "$udid" "$app"
echo "Installed $app on $sim_name"

# --- Scan ----------------------------------------------------------------------------------------

cd "$root"
mkdir -p "$results"
rm -f "$results/ios.json"

trap stop_appium EXIT
start_appium "$results/appium-ios.log"

# The first XCUITest session on a machine builds WebDriverAgent, which takes longer on CI
# runners than Node's fetch waits for a response (5 minutes). Start and end one session here
# with curl, which waits up to 20 minutes, so the test's sessions find WebDriverAgent built.
# Appium also restarts a simulator booted without its window (as above) to show it; on a slow
# runner that restart takes longer than Appium's default 2 minutes, hence the startup timeout.
echo "Starting a first session to build WebDriverAgent (this can take several minutes)"
warmup_caps="$(jq -n --arg name "$sim_name" --arg udid "$udid" '{
  capabilities: {
    alwaysMatch: {
      platformName: "iOS",
      "appium:automationName": "XCUITest",
      "appium:deviceName": $name,
      "appium:udid": $udid,
      "appium:bundleId": "com.apple.Preferences",
      "appium:wdaLaunchTimeout": 600000,
      "appium:simulatorStartupTimeout": 600000,
      "appium:newCommandTimeout": 120
    },
    firstMatch: [{}]
  }
}')"
warmup_id=""
for attempt in 1 2; do
  warmup_id="$(curl -sS -m 1200 -X POST -H 'content-type: application/json' -d "$warmup_caps" \
    "$APPIUM_URL/session" | jq -r '.value.sessionId // empty' || true)"
  [ -n "$warmup_id" ] && break
  echo "The first XCUITest session did not start (attempt $attempt of 2)"
done
if [ -n "$warmup_id" ]; then
  curl -sS -m 120 -X DELETE "$APPIUM_URL/session/$warmup_id" > /dev/null || true
  echo "WebDriverAgent is ready"
else
  echo "::warning::The first XCUITest session did not start; the scan will try again. See native-results/appium-ios.log."
fi

# --skip-nx-cache: a live device scan is never reused from the cache, even with the same inputs.
CLEAR_A11Y_NATIVE=ios \
  CLEAR_A11Y_NATIVE_APP="$app" \
  CLEAR_A11Y_NATIVE_DEVICE="$sim_name" \
  CLEAR_A11Y_APPIUM_URL="$APPIUM_URL" \
  pnpm nx run @clear-a11y/runner:test-integration --skip-nx-cache -- \
  test/native.integration.test.ts

# The test writes its report only when the scan ran: fail if it was skipped.
if [ ! -f "$results/ios.json" ]; then
  echo "native-results/ios.json is missing: the live scan was skipped." >&2
  exit 1
fi
