import { StyleSheet, Text, View } from 'react-native';

import { FocusPressable } from '../components/FocusPressable';
import { CloseIcon } from '../components/Icons';
import { ScreenLayout, textStyles } from '../components/ScreenLayout';
import { colors } from '../components/theme';
import { SCREEN_TITLES } from '../routes';

/**
 * Seeded barrier (native/target-size, WCAG 2.5.8): `close_small` is a 16×16 point close button
 * (labeled "Close"), far below the 24×24 minimum and the 44–48 point platform guidance.
 */
export function TargetSizeScreen() {
  return (
    <ScreenLayout title={SCREEN_TITLES['target-size']}>
      <View style={styles.banner}>
        <Text style={[textStyles.body, styles.message]}>Your order has shipped.</Text>
        <FocusPressable
          testID="close_small"
          accessibilityRole="button"
          accessibilityLabel="Close"
          hitSlop={0}
          style={styles.close}
          onPress={() => undefined}
        >
          <CloseIcon size={10} />
        </FocusPressable>
      </View>
    </ScreenLayout>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 24,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.divider,
    borderRadius: 8,
  },
  message: {
    flexShrink: 1,
    flexGrow: 1,
  },
  close: {
    width: 16,
    height: 16,
    borderWidth: 1,
    borderColor: colors.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
