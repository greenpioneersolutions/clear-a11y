import { Image, Pressable, Text, TouchableOpacity, View } from 'react-native';

const cartIcon = { uri: 'https://example.org/cart.png' };
const saleBanner = { uri: 'https://example.org/sale-banner.png' };
const divider = { uri: 'https://example.org/divider.png' };

interface CartBarProps {
  onCheckout: () => void;
  onOpenCart: () => void;
}

export function CartBarOk({ onCheckout, onOpenCart }: CartBarProps) {
  return (
    <View>
      {/* The banner carries information, so it has a label. */}
      <Image
        accessible
        accessibilityLabel="Summer sale: 20% off everything"
        source={saleBanner}
        testID="sale_banner_ok"
      />
      {/* Decorative: not accessible, so screen readers skip it. */}
      <Image source={divider} />
      <TouchableOpacity accessibilityRole="button" onPress={onCheckout} testID="continue_ok">
        <Text>Continue</Text>
      </TouchableOpacity>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open cart"
        onPress={onOpenCart}
        testID="cart_button_ok"
      >
        <Image source={cartIcon} />
      </Pressable>
      <Pressable role="button" aria-label="Close" onPress={onOpenCart}>
        <Image source={cartIcon} />
      </Pressable>
    </View>
  );
}
