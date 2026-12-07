import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';

import { colors } from './theme';

/**
 * The frame every screen shares: a scrolling page with a heading. The page scrolls so that text
 * at 200% size and landscape orientation never clip, except where a screen seeds that barrier.
 *
 * `scrollEnabled={false}` is for short screens whose plain text must be separate screen reader
 * stops in the Android page source. React Native makes a scrolling ScrollView keyboard-focusable
 * on Android, and Clear A11Y reads a focusable container as one stop that includes the plain
 * text inside it (as TalkBack does for a focusable card). A ScrollView that does not scroll is
 * not focusable, so each text inside it is its own stop.
 */
export function ScreenLayout({
  title,
  intro,
  scrollEnabled = true,
  children,
}: {
  title: string;
  intro?: string;
  scrollEnabled?: boolean;
  children: ReactNode;
}) {
  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      scrollEnabled={scrollEnabled}
    >
      <Text accessibilityRole="header" style={styles.title}>
        {title}
      </Text>
      {intro ? <Text style={styles.intro}>{intro}</Text> : null}
      {children}
    </ScrollView>
  );
}

export const textStyles = StyleSheet.create({
  body: {
    color: colors.text,
    fontSize: 16,
    lineHeight: 24,
  },
});

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 64,
    paddingBottom: 32,
    gap: 16,
  },
  title: {
    color: colors.text,
    fontSize: 24,
    fontWeight: '700',
  },
  intro: {
    color: colors.text,
    fontSize: 16,
    lineHeight: 24,
  },
});
