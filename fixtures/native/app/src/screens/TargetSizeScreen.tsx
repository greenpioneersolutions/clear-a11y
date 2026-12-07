import { StyleSheet, Text, View } from 'react-native';

import { FocusPressable, TextButton } from '../components/FocusPressable';
import { CloseIcon } from '../components/Icons';
import { ScreenLayout, textStyles } from '../components/ScreenLayout';
import { colors } from '../components/theme';
import { SCREEN_TITLES } from '../routes';

const noop = (): void => undefined;

/**
 * Seeded barrier (native/target-size, WCAG 2.5.8): `close_small` is a 16×16 point close button
 * (labeled "Close"), far below the 24×24 minimum and the 44–48 point platform guidance.
 *
 * WCAG lets a small target pass when it has room around it: a 24 point circle centered on it
 * must not touch another target. So the close button sits 2 points from the "Track order" button
 * (`track_button`, 48 points tall, correct on its own): the circle reaches 10 points from the
 * close button's center into the other button, and the spacing exception does not apply. This is
 * the real-world risk: people aiming for "Close" tap "Track order", and the other way round.
 */
export function TargetSizeScreen() {
  return (
    <ScreenLayout title={SCREEN_TITLES['target-size']}>
      <View style={styles.banner}>
        <Text style={textStyles.body}>Your order has shipped.</Text>
        <View style={styles.actions}>
          <TextButton
            testID="track_button"
            accessibilityRole="button"
            text="Track order"
            onPress={noop}
          />
          <FocusPressable
            testID="close_small"
            accessibilityRole="button"
            accessibilityLabel="Close"
            style={styles.close}
            onPress={noop}
          >
            <CloseIcon size={10} />
          </FocusPressable>
        </View>
      </View>
    </ScreenLayout>
  );
}

const styles = StyleSheet.create({
  banner: {
    gap: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.divider,
    borderRadius: 8,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    // 2 points between the two buttons: less than the 4 points a 16 point target would need.
    gap: 2,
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
