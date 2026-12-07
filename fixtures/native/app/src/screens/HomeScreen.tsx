import { StyleSheet } from 'react-native';

import { TextButton } from '../components/FocusPressable';
import { ScreenLayout } from '../components/ScreenLayout';
import { SCREEN_NAMES, SCREEN_TITLES, type ScreenProps } from '../routes';

/**
 * Launch screen: one link per fixture screen, so exploring can reach every screen from here.
 * Each link also opens with its deep link, `clearfixture://screen/<name>`.
 */
export function HomeScreen({ onNavigate }: ScreenProps) {
  return (
    <ScreenLayout
      title={SCREEN_TITLES.home}
      intro="Each screen seeds one accessibility barrier, or shows the correct pattern."
    >
      {SCREEN_NAMES.filter((name) => name !== 'home').map((name) => (
        <TextButton
          key={name}
          testID={`home_link_${name}`}
          accessibilityRole="link"
          text={SCREEN_TITLES[name]}
          style={styles.link}
          onPress={() => onNavigate(name)}
        />
      ))}
    </ScreenLayout>
  );
}

const styles = StyleSheet.create({
  link: {
    alignItems: 'flex-start',
  },
});
