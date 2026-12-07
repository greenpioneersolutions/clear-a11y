import { StyleSheet, View } from 'react-native';

import { colors } from './theme';

/**
 * Icons are drawn with plain Views, never text glyphs, so there is no hidden text that a
 * platform could turn into an accessible name. Each icon is hidden from assistive technology on
 * both platforms; the button around it decides what a screen reader announces.
 */

const hidden = {
  accessible: false,
  accessibilityElementsHidden: true,
  importantForAccessibility: 'no-hide-descendants',
} as const;

/** A shopping cart: a basket with two wheels. 24×24. */
export function CartIcon() {
  return (
    <View {...hidden} style={styles.cart}>
      <View style={styles.cartBasket} />
      <View style={styles.cartWheels}>
        <View style={styles.cartWheel} />
        <View style={styles.cartWheel} />
      </View>
    </View>
  );
}

/** A cross made of two rotated bars, sized to `size` points. */
export function CloseIcon({ size, color = colors.text }: { size: number; color?: string }) {
  const bar = {
    position: 'absolute' as const,
    width: size,
    height: Math.max(2, Math.round(size / 8)),
    borderRadius: 1,
    backgroundColor: color,
  };
  return (
    <View {...hidden} style={[styles.close, { width: size, height: size }]}>
      <View style={[bar, { transform: [{ rotate: '45deg' }] }]} />
      <View style={[bar, { transform: [{ rotate: '-45deg' }] }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  cart: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  cartBasket: {
    width: 20,
    height: 13,
    borderWidth: 2,
    borderTopWidth: 3,
    borderColor: colors.buttonText,
    borderBottomLeftRadius: 4,
    borderBottomRightRadius: 4,
  },
  cartWheels: {
    width: 16,
    marginTop: 2,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  cartWheel: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.buttonText,
  },
  close: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
