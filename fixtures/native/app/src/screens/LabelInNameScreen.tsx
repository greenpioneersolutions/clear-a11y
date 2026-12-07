import { Text } from 'react-native';

import { TextButton } from '../components/FocusPressable';
import { ScreenLayout, textStyles } from '../components/ScreenLayout';
import { SCREEN_TITLES } from '../routes';

/**
 * Seeded barrier (native/label-in-name, WCAG 2.5.3): `send_button` shows "Send" but its
 * accessibility label is "Submit form", so saying "Tap Send" to voice control does nothing.
 */
export function LabelInNameScreen() {
  return (
    <ScreenLayout title={SCREEN_TITLES['label-in-name']}>
      <Text style={textStyles.body}>Your message to support is ready.</Text>
      <TextButton
        testID="send_button"
        accessibilityRole="button"
        accessibilityLabel="Submit form"
        text="Send"
        onPress={() => undefined}
      />
    </ScreenLayout>
  );
}
