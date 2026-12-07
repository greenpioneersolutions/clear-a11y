import { Image, Pressable, Text, TouchableOpacity, View } from 'react-native';

const cartIcon = { uri: 'https://example.org/cart.png' };
const saleBanner = { uri: 'https://example.org/sale-banner.png' };

interface CartBarProps {
  onCheckout: () => void;
  onOpenCart: () => void;
}

export function CartBar({ onCheckout, onOpenCart }: CartBarProps) {
  return (
    <View>
      {/* Barrier: screen readers stop on the banner but hear only "image". */}
      <Image accessible source={saleBanner} testID="sale_banner" />
      {/* Barrier: pressable text with no role, so it is not announced as a button. */}
      <TouchableOpacity onPress={onCheckout} testID="continue_pressable">
        <Text>Continue</Text>
      </TouchableOpacity>
      {/* Barrier: icon-only button with a role but no label. */}
      <Pressable accessibilityRole="button" onPress={onOpenCart} testID="cart_button">
        <Image source={cartIcon} />
      </Pressable>
    </View>
  );
}
