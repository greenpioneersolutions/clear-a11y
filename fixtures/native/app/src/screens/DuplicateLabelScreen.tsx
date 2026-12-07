import { StyleSheet, Text, View } from 'react-native';

import { TextButton } from '../components/FocusPressable';
import { ScreenLayout, textStyles } from '../components/ScreenLayout';
import { colors } from '../components/theme';
import { SCREEN_TITLES } from '../routes';

const INVOICES = [
  { id: 'more_1', text: 'Invoice 1042, $120.00' },
  { id: 'more_2', text: 'Invoice 1043, $86.50' },
  { id: 'more_3', text: 'Invoice 1044, $310.25' },
] as const;

/**
 * Seeded barrier (native/duplicate-label, WCAG 2.4.6): three buttons for three different
 * invoices are all labeled "More" (`more_1`, `more_2`, `more_3`). Out of context, a screen
 * reader user cannot tell which invoice each one opens.
 */
export function DuplicateLabelScreen() {
  return (
    <ScreenLayout title={SCREEN_TITLES['duplicate-label']}>
      {INVOICES.map((invoice) => (
        <View key={invoice.id} style={styles.row}>
          <Text style={[textStyles.body, styles.invoice]}>{invoice.text}</Text>
          <TextButton
            testID={invoice.id}
            accessibilityRole="button"
            text="More"
            onPress={() => undefined}
          />
        </View>
      ))}
    </ScreenLayout>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  invoice: {
    flexShrink: 1,
    flexGrow: 1,
  },
});
