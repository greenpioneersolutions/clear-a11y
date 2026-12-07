import { StyleSheet, Text, View } from 'react-native';

import { FocusPressable } from '../components/FocusPressable';
import { CloseIcon } from '../components/Icons';
import { ScreenLayout, textStyles } from '../components/ScreenLayout';
import { colors } from '../components/theme';
import { SCREEN_TITLES } from '../routes';

/**
 * Correct pattern for the visual and reading-order rules (expect no findings):
 * - the close button is 48×48 points;
 * - "Terms apply" is #595959 on #FFFFFF (7.0:1);
 * - the paragraph has no fixed height and no line limit, so it wraps at 200% text size;
 * - the steps are in normal flow, so the visual order and the reading order match.
 *
 * The screen is short enough to fit on a phone screen at 200% text size: Android reports text
 * cut off at the bottom edge of the screen with a smaller height, which would look like text
 * that does not grow.
 */
export function OkLayoutScreen() {
  return (
    <ScreenLayout title={SCREEN_TITLES['ok-layout']}>
      <View style={styles.banner}>
        <Text style={[textStyles.body, styles.grow]}>Your order has shipped.</Text>
        <FocusPressable
          testID="ok_close_button"
          accessibilityRole="button"
          accessibilityLabel="Close"
          style={styles.close}
          onPress={() => undefined}
        >
          <CloseIcon size={20} />
        </FocusPressable>
      </View>
      <Text testID="ok_terms_text" style={styles.muted}>
        Terms apply
      </Text>
      <Text testID="ok_wrapping_text" style={textStyles.body}>
        Free returns within 30 days of delivery.
      </Text>
      <Text testID="ok_step_1" style={textStyles.body}>
        Step 1: Add your delivery address
      </Text>
      <Text testID="ok_step_2" style={textStyles.body}>
        Step 2: Choose a delivery time
      </Text>
    </ScreenLayout>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingLeft: 16,
    borderWidth: 1,
    borderColor: colors.divider,
    borderRadius: 8,
  },
  grow: {
    flexShrink: 1,
    flexGrow: 1,
  },
  close: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  muted: {
    color: colors.mutedText,
    fontSize: 16,
    lineHeight: 24,
  },
});
