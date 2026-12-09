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
# The APK defaults to $FIXTURE_APK, then to the assembleRelease output. The JSON report, the
# Appium log and the keyboard screen's page source (android-keyboard.xml, see
# check_keyboard_barrier below) are written to native-results/ at the repo root.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
root="$(cd "$here/../../.." && pwd)"
# shellcheck source=appium.sh
. "$here/appium.sh"

default_apk="$root/fixtures/native/app/android/app/build/outputs/apk/release/app-release.apk"
apk="${1:-${FIXTURE_APK:-$default_apk}}"
# The script and the test run from the repo root: resolve a relative path from here first.
case "$apk" in /*) ;; *) apk="$PWD/$apk" ;; esac
results="$root/native-results"
app_id="org.cleara11y.fixture"
keyboard_dump="$results/android-keyboard.xml"

# The keyboard screen's `unreachable_button` barrier rests on a React Native detail nobody has
# confirmed on a device (see "Known gaps" in fixtures/native/README.md): its node in the Android
# page source must say clickable="true" and focusable="false", or the keyboard check never reports
# it. This opens the screen, saves its page source to native-results/android-keyboard.xml (CI
# uploads it) and prints the button's node, with a GitHub Actions warning when it is not as
# expected. It never fails the run: the test decides that. It explains a missed
# native/keyboard-unreachable finding.
#
# It runs before Appium starts: `uiautomator dump` cannot run while the UiAutomator2 server holds
# the device's UI automation connection.
check_keyboard_barrier() {
  local node="" clickable="" focusable=""
  echo "Checking unreachable_button in the keyboard screen's page source"
  if ! adb shell am start -W -a android.intent.action.VIEW \
    -d "clearfixture://screen/keyboard" "$app_id" > /dev/null; then
    echo "::warning::Could not open clearfixture://screen/keyboard to check unreachable_button."
    return 0
  fi
  # The app loads its JavaScript bundle before it draws the screen: try for up to a minute.
  for _ in $(seq 1 20); do
    sleep 3
    if adb shell uiautomator dump /sdcard/keyboard.xml > /dev/null 2>&1 \
      && adb pull /sdcard/keyboard.xml "$keyboard_dump" > /dev/null 2>&1; then
      # The dump is one line of XML: print only the button's own <node ...> tag.
      node="$(grep -o '<node [^>]*resource-id="unreachable_button"[^>]*>' "$keyboard_dump" || true)"
      if [ -n "$node" ]; then
        break
      fi
    fi
  done
  adb shell rm -f /sdcard/keyboard.xml > /dev/null 2>&1 || true
  # Leave the app closed, as the test expects to start it itself.
  adb shell am force-stop "$app_id" > /dev/null 2>&1 || true

  if [ ! -f "$keyboard_dump" ]; then
    echo "::warning::uiautomator dump failed, so unreachable_button could not be checked."
    return 0
  fi
  if [ -z "$node" ]; then
    echo "::warning::unreachable_button is not in the keyboard screen's page source (native-results/android-keyboard.xml), so native/keyboard-unreachable will be missed."
    return 0
  fi
  echo "unreachable_button: $node"
  # The leading space keeps long-clickable="..." from matching clickable="...".
  clickable="$(printf '%s\n' "$node" | sed -n 's/.* clickable="\([a-z]*\)".*/\1/p')"
  focusable="$(printf '%s\n' "$node" | sed -n 's/.* focusable="\([a-z]*\)".*/\1/p')"
  if [ "$clickable" = "true" ] && [ "$focusable" = "false" ]; then
    echo "unreachable_button is clickable=\"true\" focusable=\"false\", as the keyboard barrier needs."
  else
    echo "::warning::unreachable_button is clickable=\"$clickable\" focusable=\"$focusable\" in the page source; the keyboard barrier needs clickable=\"true\" focusable=\"false\", so native/keyboard-unreachable will be missed. See Known gaps in fixtures/native/README.md for the fallback."
  fi
  return 0
}

# The CI emulator renders in software and is slow, so its home screen app (Pixel Launcher) sometimes
# stops responding. Android then puts an "isn't responding" (ANR) dialog over whatever is on screen,
# including the fixture app, and the scan sees the dialog on every screen instead of the app (issue
# #55). This turns error and ANR dialogs off for the rest of the run (Android then closes an app that
# stops responding instead of asking) and closes a dialog that is already showing, which can appear
# while the emulator boots. It only changes the emulator, and it never fails the run.
#
# Like check_keyboard_barrier, it runs before Appium starts, because it uses `uiautomator dump`.
quiet_system_dialogs() {
  local dump node title button x1 y1 x2 y2 error="" checked="" closed=0
  if ! adb shell settings put global hide_error_dialogs 1 > /dev/null 2>&1; then
    echo "::warning::Could not turn off error dialogs on the emulator (hide_error_dialogs)."
  fi
  dump="$(mktemp)"
  # Right after boot the UI is often not idle yet and `uiautomator dump` fails, so try for up to a
  # minute, as check_keyboard_barrier does. Close at most 5 dialogs.
  for _ in $(seq 1 20); do
    if ! error="$(adb shell uiautomator dump /sdcard/dialogs.xml 2>&1)" \
      || ! adb pull /sdcard/dialogs.xml "$dump" > /dev/null 2>&1; then
      sleep 3
      continue
    fi
    # Error and ANR dialogs have "Close app" (aerr_close) and "Wait" (aerr_wait) buttons.
    if ! grep -q 'resource-id="android:id/aerr_' "$dump"; then
      checked=yes
      break
    fi
    if [ "$closed" -ge 5 ]; then
      echo "::warning::A system dialog is still on the emulator's screen after closing 5; the scan may see it instead of the app."
      checked=still-showing
      break
    fi
    title="$(grep -o '<node [^>]*resource-id="android:id/alertTitle"[^>]*>' "$dump" \
      | sed -n 's/.* text="\([^"]*\)".*/\1/p' || true)"
    echo "::warning::Closing a system dialog on the emulator: ${title:-untitled}"
    # "Close app" ends the app that stopped responding; Android starts the launcher again itself.
    node=""
    for button in aerr_close aerr_wait; do
      node="$(grep -o "<node [^>]*resource-id=\"android:id/$button\"[^>]*>" "$dump" || true)"
      [ -n "$node" ] && break
    done
    x2=""
    read -r x1 y1 x2 y2 < <(printf '%s\n' "$node" \
      | sed -n 's/.* bounds="\[\([0-9]*\),\([0-9]*\)\]\[\([0-9]*\),\([0-9]*\)\]".*/\1 \2 \3 \4/p') || true
    if [ -n "${x2:-}" ]; then
      adb shell input tap $(((x1 + x2) / 2)) $(((y1 + y2) / 2)) > /dev/null 2>&1 || true
    else
      adb shell input keyevent KEYCODE_BACK > /dev/null 2>&1 || true
    fi
    closed=$((closed + 1))
    sleep 2
  done
  case "$checked" in
    yes) echo "No system error dialog on screen (closed ${closed})." ;;
    still-showing) ;;
    *) echo "::warning::uiautomator dump kept failing for a minute, so the screen was not checked for system dialogs: ${error:-no output}" ;;
  esac
  adb shell rm -f /sdcard/dialogs.xml > /dev/null 2>&1 || true
  rm -f "$dump"
  return 0
}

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
rm -f "$results/android.json" "$keyboard_dump"

adb wait-for-device
quiet_system_dialogs
adb install -r "$apk"
serial="$(adb get-serialno)"
echo "Installed $apk on $serial"

check_keyboard_barrier

trap stop_appium EXIT
start_appium "$results/appium-android.log"

# --skip-nx-cache: a live device scan is never reused from the cache, even with the same inputs.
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
