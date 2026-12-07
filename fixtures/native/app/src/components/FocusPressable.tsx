import { useState, type ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { colors } from './theme';

export type FocusPressableProps = Omit<PressableProps, 'style' | 'children'> & {
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
};

/**
 * A Pressable with a visible keyboard focus style: a darker fill and a black ring while it has
 * focus. It adds nothing else (no role, no label), so each screen states exactly what it sets.
 * The `keyboard` screen's `no_focus_style` barrier deliberately uses a plain Pressable instead.
 */
export function FocusPressable({ style, onFocus, onBlur, ...rest }: FocusPressableProps) {
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      {...rest}
      onFocus={(event) => {
        setFocused(true);
        onFocus?.(event);
      }}
      onBlur={(event) => {
        setFocused(false);
        onBlur?.(event);
      }}
      style={({ pressed }) => [
        styles.base,
        style,
        pressed && styles.pressed,
        focused && styles.focused,
      ]}
    />
  );
}

export type TextButtonProps = FocusPressableProps & {
  /** The text drawn on the button. */
  text: string;
};

/**
 * A 48×48-minimum button with white text on blue and a visible focus style. It sets no role and
 * no label: callers pass `accessibilityRole` / `accessibilityLabel` themselves.
 */
export function TextButton({ text, style, ...rest }: TextButtonProps) {
  return (
    <FocusPressable {...rest} style={[buttonStyles.button, style]}>
      <Text style={buttonStyles.text}>{text}</Text>
    </FocusPressable>
  );
}

const styles = StyleSheet.create({
  base: {
    borderWidth: 3,
    borderColor: colors.background,
  },
  pressed: {
    backgroundColor: colors.buttonPressed,
  },
  focused: {
    backgroundColor: colors.buttonFocused,
    borderColor: colors.focusRing,
  },
});

export const buttonStyles = StyleSheet.create({
  button: {
    minWidth: 48,
    minHeight: 48,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: colors.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    color: colors.buttonText,
    fontSize: 16,
    fontWeight: '600',
  },
});
