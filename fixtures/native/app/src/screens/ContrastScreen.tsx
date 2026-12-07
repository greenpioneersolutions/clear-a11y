import { StyleSheet, Text } from 'react-native';

import { ScreenLayout, textStyles } from '../components/ScreenLayout';
import { colors } from '../components/theme';
import { SCREEN_TITLES } from '../routes';

/**
 * Seeded barrier (native/contrast, WCAG 1.4.3): `low_contrast_text` is #AAAAAA on #FFFFFF
 * (2.32:1, below the 4.5:1 minimum for body text). Everything else on the screen passes.
 */
export function ContrastScreen() {
  return (
    <ScreenLayout title={SCREEN_TITLES.contrast}>
      <Text style={textStyles.body}>Annual plan: $96 per year.</Text>
      <Text testID="low_contrast_text" style={styles.lowContrast}>
        Terms apply
      </Text>
    </ScreenLayout>
  );
}

const styles = StyleSheet.create({
  lowContrast: {
    color: colors.lowContrastText,
    backgroundColor: colors.background,
    fontSize: 16,
    lineHeight: 24,
  },
});
