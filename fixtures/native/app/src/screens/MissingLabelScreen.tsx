import { StyleSheet, Text, View } from 'react-native';

import { FocusPressable, buttonStyles } from '../components/FocusPressable';
import { CartIcon } from '../components/Icons';
import { ScreenLayout, textStyles } from '../components/ScreenLayout';
import { SCREEN_TITLES } from '../routes';

/**
 * Seeded barrier (native/missing-label, WCAG 4.1.2): `cart_button` is an icon-only button with
 * the button role and no accessibility label. The icon is drawn with Views (no text), so a
 * screen reader announces only "button".
 */
export function MissingLabelScreen() {
  return (
    <ScreenLayout title={SCREEN_TITLES['missing-label']}>
      <View style={styles.row}>
        <Text style={[textStyles.body, styles.product]}>Linen shirt, $40</Text>
        <FocusPressable
          testID="cart_button"
          accessibilityRole="button"
          style={buttonStyles.button}
          onPress={() => undefined}
        >
          <CartIcon />
        </FocusPressable>
      </View>
    </ScreenLayout>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  product: {
    flexShrink: 1,
  },
});
