import { Text } from 'react-native';

import { TextButton } from '../components/FocusPressable';
import { ScreenLayout, textStyles } from '../components/ScreenLayout';
import { SCREEN_TITLES } from '../routes';

/**
 * Correct pattern for the keyboard rules (expect no findings): every control is focusable, the
 * focus order follows the visual order (top to bottom), and each control shows a dark fill and a
 * black ring while it has focus.
 */
export function OkKeyboardScreen() {
  return (
    <ScreenLayout title={SCREEN_TITLES['ok-keyboard']}>
      <Text style={textStyles.body}>Your draft reply is ready.</Text>
      <TextButton
        testID="ok_save_button"
        accessibilityRole="button"
        focusable
        text="Save draft"
        onPress={() => undefined}
      />
      <TextButton
        testID="ok_preview_button"
        accessibilityRole="button"
        focusable
        text="Preview"
        onPress={() => undefined}
      />
      <TextButton
        testID="ok_send_button"
        accessibilityRole="button"
        focusable
        text="Send now"
        onPress={() => undefined}
      />
    </ScreenLayout>
  );
}
