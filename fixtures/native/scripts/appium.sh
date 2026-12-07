# Shared by run-android.sh and run-ios.sh: source it, do not run it.
#
# start_appium <log file>   Starts Appium (3) on 127.0.0.1:$APPIUM_PORT in the background and waits
#                           until its /status endpoint answers, for 2 minutes at most.
# stop_appium               Stops the Appium server start_appium started, if it still runs.
#
# APPIUM_URL is set for the caller, to pass on to the test as CLEAR_A11Y_APPIUM_URL.

APPIUM_PORT="${APPIUM_PORT:-4723}"
APPIUM_URL="http://127.0.0.1:${APPIUM_PORT}"
APPIUM_PID=""

start_appium() {
  local log="$1"
  # Appium only listens on localhost. --relaxed-security lets the drivers use features such as
  # shell commands that are off by default; these are throwaway emulators and simulators.
  appium --address 127.0.0.1 --port "$APPIUM_PORT" --relaxed-security \
    --log "$log" --log-no-colors > /dev/null 2>&1 &
  APPIUM_PID=$!
  for _ in $(seq 1 60); do
    if curl -fs "$APPIUM_URL/status" > /dev/null 2>&1; then
      echo "Appium is ready at $APPIUM_URL"
      return 0
    fi
    if ! kill -0 "$APPIUM_PID" 2> /dev/null; then
      echo "Appium stopped before it was ready. Its log: $log" >&2
      return 1
    fi
    sleep 2
  done
  echo "Appium did not answer on $APPIUM_URL/status within 2 minutes. Its log: $log" >&2
  return 1
}

stop_appium() {
  if [ -n "$APPIUM_PID" ] && kill -0 "$APPIUM_PID" 2> /dev/null; then
    kill "$APPIUM_PID" 2> /dev/null || true
    wait "$APPIUM_PID" 2> /dev/null || true
  fi
  APPIUM_PID=""
}
