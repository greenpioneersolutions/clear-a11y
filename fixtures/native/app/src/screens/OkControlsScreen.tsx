import { StyleSheet, Text, View } from 'react-native';

import { FocusPressable, TextButton, buttonStyles } from '../components/FocusPressable';
import { CartIcon } from '../components/Icons';
import { ScreenLayout, textStyles } from '../components/ScreenLayout';
import { SCREEN_TITLES } from '../routes';

const INVOICES = [
  { id: 'ok_edit_1042', number: '1042' },
  { id: 'ok_edit_1043', number: '1043' },
  { id: 'ok_edit_1044', number: '1044' },
] as const;

/**
 * Correct pattern for the structure rules (expect no findings):
 * - the icon-only cart button has the button role and the label "Add to cart";
 * - the "Send" button's label is exactly its visible text;
 * - each invoice button has a distinct visible text and label;
 * - every pressable control has the button role.
 *
 * The screen is short enough to fit on a phone screen at 200% text size: Android reports text
 * cut off at the bottom edge of the screen with a smaller height, which would look like text
 * that does not grow.
 */
export function OkControlsScreen() {
  return (
    <ScreenLayout title={SCREEN_TITLES['ok-controls']}>
      <View style={styles.row}>
        <Text style={[textStyles.body, styles.grow]}>Linen shirt, $40</Text>
        <FocusPressable
          testID="ok_cart_button"
          accessibilityRole="button"
          accessibilityLabel="Add to cart"
          style={buttonStyles.button}
          onPress={() => undefined}
        >
          <CartIcon />
        </FocusPressable>
      </View>
      <TextButton
        testID="ok_send_button"
        accessibilityRole="button"
        accessibilityLabel="Send"
        text="Send"
        onPress={() => undefined}
      />
      {INVOICES.map((invoice) => (
        <TextButton
          key={invoice.id}
          testID={invoice.id}
          accessibilityRole="button"
          text={`Edit invoice ${invoice.number}`}
          onPress={() => undefined}
        />
      ))}
      <TextButton
        testID="ok_continue_button"
        accessibilityRole="button"
        text="Continue"
        onPress={() => undefined}
      />
    </ScreenLayout>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  grow: {
    flexShrink: 1,
    flexGrow: 1,
  },
});
