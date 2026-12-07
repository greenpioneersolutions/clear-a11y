import * as Linking from 'expo-linking';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';

import { colors } from './src/components/theme';
import { SCREENS } from './src/registry';
import { screenFromUrl, type ScreenName } from './src/routes';

/**
 * Routes `clearfixture://screen/<name>` deep links to a screen (unknown names open home). It
 * reads the URL the app was launched with and every URL opened while it runs. No navigation
 * library: the current screen is one piece of state. Android's back button returns home.
 */
export default function App() {
  const [screen, setScreen] = useState<ScreenName>('home');

  useEffect(() => {
    let active = true;
    Linking.getInitialURL()
      .then((url) => {
        if (active && url) setScreen(screenFromUrl(url));
      })
      .catch(() => undefined);
    const subscription = Linking.addEventListener('url', ({ url }) => {
      setScreen(screenFromUrl(url));
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (screen === 'home') return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setScreen('home');
      return true;
    });
    return () => subscription.remove();
  }, [screen]);

  const Screen = SCREENS[screen];
  return (
    <View style={styles.app}>
      <Screen key={screen} onNavigate={setScreen} />
      <StatusBar style="dark" />
    </View>
  );
}

const styles = StyleSheet.create({
  app: {
    flex: 1,
    backgroundColor: colors.background,
  },
});
