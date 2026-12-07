import { StyleSheet, Text, View } from 'react-native';

import { ScreenLayout, textStyles } from '../components/ScreenLayout';
import { colors } from '../components/theme';
import { SCREEN_TITLES } from '../routes';

/**
 * Seeded barriers (native/text-scaling, WCAG 1.4.4):
 * - `fixed_height_text` sits in a 20 point tall box (`fixed_height_box`, overflow hidden) and is
 *   limited to one line, so at 200% text size it is cut off instead of growing. Its line height
 *   fills the box exactly, so the part that stays visible is no taller than before: Android
 *   reports the bounds of a view clipped to its parents, and the check sees text that does not
 *   grow. Where the platform reports the full height instead, the text runs past its box and the
 *   check sees clipped text. Either way one finding points at `fixed_height_text`.
 * - `no_scaling_text` sets allowFontScaling={false}, so it ignores the user's text size setting.
 *
 * The heading, the intro and the last paragraph grow normally. They keep the share of text that
 * does not grow under the 60% at which the check reports one finding for the whole screen
 * instead of one per text.
 */
export function TextScalingScreen() {
  return (
    <ScreenLayout
      title={SCREEN_TITLES['text-scaling']}
      intro="Your basket is saved for 7 days."
    >
      <View testID="fixed_height_box" style={styles.fixedHeight}>
        <Text testID="fixed_height_text" numberOfLines={1} style={styles.fixedHeightText}>
          Free returns within 30 days
        </Text>
      </View>
      <Text testID="no_scaling_text" allowFontScaling={false} style={textStyles.body}>
        Prices include sales tax
      </Text>
      <Text style={textStyles.body}>Delivery is free on orders over $50.</Text>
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
    lineHeight: 20,
  },
});
