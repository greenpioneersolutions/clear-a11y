import { Text } from 'react-native';

import { TextButton } from '../components/FocusPressable';
import { ScreenLayout, textStyles } from '../components/ScreenLayout';
import { SCREEN_TITLES } from '../routes';

/**
 * Seeded barrier (native/missing-role, WCAG 4.1.2): `continue_pressable` looks and acts like a
 * button but sets no accessibilityRole, so a screen reader announces "Continue" without saying
 * it is a button.
 */
export function MissingRoleScreen() {
  return (
    <ScreenLayout title={SCREEN_TITLES['missing-role']}>
      <Text style={textStyles.body}>Step 1 of 3: your details are saved.</Text>
      <TextButton testID="continue_pressable" text="Continue" onPress={() => undefined} />
    </ScreenLayout>
  );
}
