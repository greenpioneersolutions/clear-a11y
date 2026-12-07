import type { ComponentType } from 'react';

import type { ScreenName, ScreenProps } from './routes';
import { ContrastScreen } from './screens/ContrastScreen';
import { DuplicateLabelScreen } from './screens/DuplicateLabelScreen';
import { HomeScreen } from './screens/HomeScreen';
import { KeyboardScreen } from './screens/KeyboardScreen';
import { LabelInNameScreen } from './screens/LabelInNameScreen';
import { MissingLabelScreen } from './screens/MissingLabelScreen';
import { MissingRoleScreen } from './screens/MissingRoleScreen';
import { OkControlsScreen } from './screens/OkControlsScreen';
import { OkKeyboardScreen } from './screens/OkKeyboardScreen';
import { OkLayoutScreen } from './screens/OkLayoutScreen';
import { OrientationLockScreen } from './screens/OrientationLockScreen';
import { SwipeOrderScreen } from './screens/SwipeOrderScreen';
import { TargetSizeScreen } from './screens/TargetSizeScreen';
import { TextScalingScreen } from './screens/TextScalingScreen';

/** The component for every screen name. A missing entry is a type error. */
export const SCREENS: Record<ScreenName, ComponentType<ScreenProps>> = {
  home: HomeScreen,
  'missing-label': MissingLabelScreen,
  'label-in-name': LabelInNameScreen,
  'duplicate-label': DuplicateLabelScreen,
  'missing-role': MissingRoleScreen,
  'swipe-order': SwipeOrderScreen,
  'target-size': TargetSizeScreen,
  contrast: ContrastScreen,
  'text-scaling': TextScalingScreen,
  'orientation-lock': OrientationLockScreen,
  keyboard: KeyboardScreen,
  'ok-controls': OkControlsScreen,
  'ok-layout': OkLayoutScreen,
  'ok-keyboard': OkKeyboardScreen,
};
