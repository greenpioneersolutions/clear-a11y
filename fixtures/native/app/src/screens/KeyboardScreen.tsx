import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { TextButton, buttonStyles } from '../components/FocusPressable';
import { ScreenLayout, textStyles } from '../components/ScreenLayout';
import { colors } from '../components/theme';
import { SCREEN_TITLES } from '../routes';

const noop = (): void => undefined;

/**
 * Seeded barriers (Android keyboard walks; iOS keyboard walks are not supported):
 *
 * - native/keyboard-unreachable (WCAG 2.1.1): `unreachable_button` is the native equivalent of a
 *   web `<div role="button" onclick>`. It is a plain View with a touch handler instead of a
 *   Pressable. TalkBack still finds it and announces "Save draft, button", and a finger can tap
 *   it, but Tab never moves keyboard focus to it, so keyboard and switch users cannot reach it.
 *
 *   The check only reports a control whose node in the Android page source says
 *   `clickable="true"` (what Clear A11Y calls "actionable") and that Tab never focuses. So the
 *   barrier works only if `unreachable_button` has `clickable="true"` and `focusable="false"` in
 *   the page source.
 *
 *   Why not `<Pressable focusable={false}>`? In React Native's Android code (ReactViewManager, as
 *   read in the 0.83 sources), the `focusable` prop only adds or removes the click listener:
 *   `false` makes the view not clickable and leaves it keyboard-focusable. Keyboard focus is set
 *   by `accessible` (true by default on a Pressable). So that Pressable can still be reached with
 *   Tab, and its node stops saying it can be clicked: the opposite of the barrier. This View:
 *   - is not keyboard-focusable: `accessible` is false on Android, which turns keyboard focus
 *     off, and no `focusable` prop is passed, so nothing turns it back on;
 *   - should still be reported as clickable, but this is UNVERIFIED. The View has no click
 *     listener. In the React Native 0.83 sources, the accessibility delegate
 *     (ReactAccessibilityDelegate.setRole) marks the node of a view with the button role as
 *     clickable, and that node is what UiAutomator2 reads. Nobody has checked this for the React
 *     Native version this app pins, or on a device; see "Known gaps" in fixtures/native/README.md.
 *     fixtures/native/scripts/run-android.sh checks it before every scan: it prints this node from
 *     the page source and warns when it is not clickable="true" focusable="false".
 *     The "activate" action adds a click action to the node but does not, on its own, make the
 *     node clickable, and the responder handlers run in JavaScript only and change nothing in the
 *     page source;
 *   - is named by `accessibilityLabel`, and still works: by touch through the responder handlers,
 *     and for TalkBack's double tap and VoiceOver's activate through the "activate" action.
 *   On iOS `accessible` is set so VoiceOver users get one "Save draft" button.
 *
 *   Another clickable but not focusable pattern is `<Pressable accessible={false}>`: its default
 *   `focusable` installs a real click listener, and `accessible={false}` turns keyboard focus off.
 *   But the `focusable` prop also turns keyboard focus on, so whether the Pressable ends up
 *   focusable depends on the order in which React Native applies the two props. This View does
 *   not depend on that order, so it is the first choice; the Pressable is the fallback if the
 *   page source ever shows `clickable="false"` here.
 *
 * - native/focus-visible (WCAG 2.4.7): `no_focus_style` is a Pressable that has keyboard focus
 *   but nothing on screen shows it: the web's `outline: none` with no replacement. Android 8 and
 *   later draw a faint default highlight on a focused view that has no focus style of its own, so
 *   a copy of the button's look is drawn on top of it (`pointerEvents="none"`, hidden from
 *   assistive technology). Taps go through to the Pressable; the highlight underneath never shows.
 *
 * `discard_button` is a correct control with a visible focus style. With two reachable controls,
 * Tab goes around the screen and back to the first one, which the keyboard walk needs before it
 * reports a control that focus never reached.
 */
export function KeyboardScreen() {
  return (
    <ScreenLayout title={SCREEN_TITLES.keyboard}>
      <Text style={textStyles.body}>Your draft reply is ready.</Text>
      <TextButton
        testID="discard_button"
        accessibilityRole="button"
        text="Discard"
        onPress={noop}
      />
      <View
        testID="unreachable_button"
        accessible={Platform.OS === 'ios'}
        accessibilityRole="button"
        accessibilityLabel="Save draft"
        accessibilityActions={[{ name: 'activate' }]}
        onAccessibilityAction={noop}
        onStartShouldSetResponder={() => true}
        onResponderRelease={noop}
        style={[buttonStyles.button, styles.border]}
      >
        <Text style={buttonStyles.text}>Save draft</Text>
      </View>
      <View>
        <Pressable
          testID="no_focus_style"
          accessibilityRole="button"
          style={[buttonStyles.button, styles.border]}
          onPress={noop}
        >
          <Text style={buttonStyles.text}>Send now</Text>
        </Pressable>
        <View
          pointerEvents="none"
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[buttonStyles.button, styles.border, StyleSheet.absoluteFill]}
        >
          <Text style={buttonStyles.text}>Send now</Text>
        </View>
      </View>
    </ScreenLayout>
  );
}

const styles = StyleSheet.create({
  // The same 3 point border as the buttons with a focus style, so all buttons line up. It stays
  // white: nothing changes on focus.
  border: {
    borderWidth: 3,
    borderColor: colors.background,
  },
});
