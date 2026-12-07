import { Pressable, StyleSheet, Text } from 'react-native';

import { TextButton, buttonStyles } from '../components/FocusPressable';
import { ScreenLayout, textStyles } from '../components/ScreenLayout';
import { colors } from '../components/theme';
import { SCREEN_TITLES } from '../routes';

/**
 * Seeded barriers (Android keyboard walks; iOS keyboard walks are not supported):
 * - native/keyboard-unreachable (WCAG 2.1.1): `unreachable_button` sets focusable={false}, so a
 *   hardware keyboard or switch user cannot move to it with Tab or the arrow keys.
 * - native/focus-visible (WCAG 2.4.7): `no_focus_style` is a plain Pressable whose look does not
 *   change when it has focus, so a keyboard user cannot see where focus is.
 */
export function KeyboardScreen() {
  return (
    <ScreenLayout title={SCREEN_TITLES.keyboard}>
      <Text style={textStyles.body}>Your draft reply is ready.</Text>
      <TextButton
        testID="unreachable_button"
        accessibilityRole="button"
        focusable={false}
        text="Save draft"
        onPress={() => undefined}
      />
      <Pressable
        testID="no_focus_style"
        accessibilityRole="button"
        focusable
        style={[buttonStyles.button, styles.noFocusStyle]}
        onPress={() => undefined}
      >
        <Text style={buttonStyles.text}>Send now</Text>
      </Pressable>
    </ScreenLayout>
  );
}

const styles = StyleSheet.create({
  // The same border as the other buttons, but nothing changes on focus.
  noFocusStyle: {
    borderWidth: 3,
    borderColor: colors.background,
  },
});
