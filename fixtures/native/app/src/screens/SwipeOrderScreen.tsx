import { StyleSheet, Text, View } from 'react-native';

import { ScreenLayout, textStyles } from '../components/ScreenLayout';
import { SCREEN_TITLES } from '../routes';

/**
 * Seeded barrier (native/swipe-order, WCAG 1.3.2): "Step 2" (`step_2`) is drawn above "Step 1"
 * (`step_1`), but it comes later in the view tree, so a screen reader swiping forward reads
 * Step 1 first and then jumps back up the screen to Step 2.
 *
 * How it is built, so the barrier shows on both platforms:
 * - Each step sits in its own container, and the containers keep the tree order. Android sorts
 *   sibling views by their position on screen before it builds the accessibility tree, so two
 *   sibling texts would be read top to bottom whatever the tree says. The containers are siblings
 *   too, but the first one starts higher (at the top of the steps area, where it leaves room
 *   for Step 2) than the second (8 points lower), so the sort keeps them in tree order.
 * - `collapsable={false}` keeps React Native from removing the containers as layout-only views,
 *   which would make the two texts siblings again.
 * - The page does not scroll (`scrollEnabled={false}`): on Android a scrolling ScrollView is
 *   focusable, and the texts inside it would not be separate stops in the page source.
 */
export function SwipeOrderScreen() {
  return (
    <ScreenLayout title={SCREEN_TITLES['swipe-order']} scrollEnabled={false}>
      <View style={styles.steps}>
        <View collapsable={false} style={styles.first}>
          <Text testID="step_1" style={textStyles.body}>
            Step 1: Add your delivery address
          </Text>
        </View>
        <View collapsable={false} style={styles.second}>
          <Text testID="step_2" style={textStyles.body}>
            Step 2: Choose a delivery time
          </Text>
        </View>
      </View>
    </ScreenLayout>
  );
}

const styles = StyleSheet.create({
  steps: {
    position: 'relative',
    minHeight: 160,
  },
  // In normal flow from the top of the steps area; Step 1 is pushed down below where Step 2 is
  // drawn.
  first: {
    paddingTop: 96,
  },
  // Drawn over the top of the first container, 8 points lower than it starts.
  second: {
    position: 'absolute',
    top: 8,
    left: 0,
    right: 0,
  },
});
