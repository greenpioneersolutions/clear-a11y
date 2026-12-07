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
 *   Why not `<Pressable focusable={false}>`? On Android, React Native's `focusable` prop decides
 *   whether the view is *clickable*, and `accessible` (true by default on a Pressable) decides
 *   whether it is *keyboard-focusable*. So `focusable={false}` on a Pressable leaves it reachable
 *   with Tab and only stops the page source from saying it can be clicked: the opposite of the
 *   barrier. This View instead:
 *   - is not keyboard-focusable: `accessible` is false on Android (true would make the view
 *     focusable) and the View has no click listener;
 *   - is still a button for assistive technology: `accessibilityRole="button"` makes React Native
 *     report it as clickable (`clickable="true"` in UiAutomator2), and `accessibilityLabel` names
 *     it, so Clear A11Y sees an accessible, actionable control that Tab never reaches;
 *   - still works: by touch through the responder handlers, and for TalkBack's double tap and
 *     VoiceOver's activate through the "activate" accessibility action.
 *   On iOS `accessible` is set so VoiceOver users get one "Save draft" button.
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
