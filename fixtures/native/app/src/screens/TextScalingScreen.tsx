import { StyleSheet, Text, View } from 'react-native';

import { ScreenLayout, textStyles } from '../components/ScreenLayout';
import { colors } from '../components/theme';
import { SCREEN_TITLES } from '../routes';

/**
 * Seeded barriers (native/text-scaling, WCAG 1.4.4):
 * - `fixed_height_text` sits in a 20 point tall container and is limited to one line, so at 200%
 *   text size it is cut off (ellipsized and clipped) instead of growing.
 * - `no_scaling_text` sets allowFontScaling={false}, so it ignores the user's text size setting.
 */
export function TextScalingScreen() {
  return (
    <ScreenLayout title={SCREEN_TITLES['text-scaling']}>
      <View style={styles.fixedHeight}>
        <Text testID="fixed_height_text" numberOfLines={1} style={styles.fixedHeightText}>
          Free returns within 30 days
        </Text>
      </View>
      <Text testID="no_scaling_text" allowFontScaling={false} style={textStyles.body}>
        Prices include sales tax
      </Text>
    </ScreenLayout>
  );
}

const styles = StyleSheet.create({
  fixedHeight: {
    height: 20,
    overflow: 'hidden',
  },
  fixedHeightText: {
    color: colors.text,
    fontSize: 14,
  },
});
