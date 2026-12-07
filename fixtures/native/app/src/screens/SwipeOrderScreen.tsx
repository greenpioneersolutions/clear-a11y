import { StyleSheet, Text, View } from 'react-native';

import { ScreenLayout, textStyles } from '../components/ScreenLayout';
import { SCREEN_TITLES } from '../routes';

/**
 * Seeded barrier (native/swipe-order, WCAG 1.3.2): "Step 2" (`step_2`) is absolutely positioned
 * at the top, so it is drawn above "Step 1" (`step_1`), but it comes later in the view tree, so
 * a screen reader swiping forward reads Step 1 first and then jumps back up to Step 2.
 */
export function SwipeOrderScreen() {
  return (
    <ScreenLayout title={SCREEN_TITLES['swipe-order']}>
      <View style={styles.steps}>
        <Text testID="step_1" style={[textStyles.body, styles.step1]}>
          Step 1: Add your delivery address
        </Text>
        <Text testID="step_2" style={[textStyles.body, styles.step2]}>
          Step 2: Choose a delivery time
        </Text>
      </View>
    </ScreenLayout>
  );
}

const styles = StyleSheet.create({
  steps: {
    position: 'relative',
    minHeight: 160,
  },
  step1: {
    marginTop: 96,
  },
  step2: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
});
