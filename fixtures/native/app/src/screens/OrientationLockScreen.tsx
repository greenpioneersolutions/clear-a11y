import * as ScreenOrientation from 'expo-screen-orientation';
import { useEffect } from 'react';
import { Text } from 'react-native';

import { ScreenLayout, textStyles } from '../components/ScreenLayout';
import { SCREEN_TITLES } from '../routes';

/**
 * Seeded barrier (native/orientation-lock, WCAG 1.3.4): this screen locks itself to portrait
 * when it opens, so someone with a device mounted in landscape (for example on a wheelchair)
 * cannot use it. It unlocks again when it closes; every other screen follows the device.
 */
export function OrientationLockScreen() {
  useEffect(() => {
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(
      () => undefined,
    );
    return () => {
      ScreenOrientation.unlockAsync().catch(() => undefined);
    };
  }, []);

  return (
    <ScreenLayout title={SCREEN_TITLES['orientation-lock']}>
      <Text style={textStyles.body}>Scan the code on your ticket at the gate.</Text>
    </ScreenLayout>
  );
}
