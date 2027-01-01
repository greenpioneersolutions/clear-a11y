import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { contrastRatio } from '@clear-a11y/core';
import { describe, expect, it } from 'vitest';
import {
  COLOR_NAMES,
  COLOR_ROLES,
  CONTRAST_PAIRS,
  MIN_RATIO,
  TIERS,
  hexToRgb,
  palette,
  radius,
  space,
  typeScale,
  type ColorName,
  type ThemeName,
} from './tokens.ts';

const css = readFileSync(join(import.meta.dirname, 'tokens.css'), 'utf-8');
const THEMES: ThemeName[] = ['light', 'dark'];

/** The declarations of the rule whose selector list pins `data-ca-theme` to `theme`. */
function themeBlock(theme: ThemeName): Record<string, string> {
  const start = css.search(new RegExp(`\\[data-ca-theme=['"]${theme}['"]\\]`));
  expect(start, `tokens.css has a [data-ca-theme='${theme}'] rule`).toBeGreaterThan(-1);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  const body = css.slice(open + 1, close);
  const out: Record<string, string> = {};
  for (const line of body.split(';')) {
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const name = line.slice(0, colon).trim();
    if (name.startsWith('--ca-color-'))
      out[name.slice('--ca-color-'.length)] = line.slice(colon + 1).trim();
  }
  return out;
}

const ratio = (theme: ThemeName, fg: ColorName, bg: ColorName) =>
  contrastRatio(hexToRgb(palette[theme][fg]), hexToRgb(palette[theme][bg]));

describe('brand tokens', () => {
  it.each(THEMES)('tokens.css and tokens.ts hold the same %s colours', (theme) => {
    const fromCss = themeBlock(theme);
    expect(Object.keys(fromCss).sort()).toEqual([...COLOR_NAMES].sort());
    for (const name of COLOR_NAMES) {
      expect(fromCss[name]?.toLowerCase(), `--ca-color-${name} (${theme})`).toBe(
        palette[theme][name].toLowerCase(),
      );
    }
  });

  it('tokens.css and tokens.ts hold the same type scale, spacing and radius', () => {
    const rootBlock = css.slice(css.indexOf(':root {'), css.indexOf('}', css.indexOf(':root {')));
    const value = (name: string) => {
      const start = rootBlock.indexOf(`${name}:`);
      expect(start, `${name} is defined in tokens.css`).toBeGreaterThan(-1);
      return rootBlock.slice(start + name.length + 1, rootBlock.indexOf(';', start)).trim();
    };
    for (const [k, v] of Object.entries(typeScale)) expect(value(`--ca-text-${k}`)).toBe(v);
    for (const [k, v] of Object.entries(space)) expect(value(`--ca-space-${k}`)).toBe(v);
    for (const [k, v] of Object.entries(radius)) expect(value(`--ca-radius-${k}`)).toBe(v);
  });

  it("keeps type sizes in rem, so text follows the reader's text size (WCAG 1.4.4)", () => {
    for (const [k, v] of Object.entries(typeScale))
      expect(v, `--ca-text-${k}`).toMatch(/^\d+(\.\d+)?rem$/);
  });

  it('gives every colour a role and every tier a colour token', () => {
    expect(Object.keys(COLOR_ROLES).sort()).toEqual([...COLOR_NAMES].sort());
    for (const tier of TIERS) {
      expect(COLOR_NAMES).toContain(tier.token);
      expect(COLOR_NAMES).toContain(`${tier.token}-tint`);
    }
  });

  it('parses only #rrggbb colours', () => {
    expect(hexToRgb('#1457d6')).toEqual({ r: 0x14, g: 0x57, b: 0xd6 });
    expect(() => hexToRgb('#fff')).toThrow();
    expect(() => hexToRgb('rgb(0 0 0)')).toThrow();
  });

  // WCAG 1.4.3: 4.5:1 for text. WCAG 1.4.11: 3:1 for large text, UI component edges, graphics
  // and the focus ring against the colours next to it.
  it.each(THEMES)('every token pair has enough contrast in the %s theme', (theme) => {
    const failures = CONTRAST_PAIRS.map((p) => ({ ...p, ratio: ratio(theme, p.fg, p.bg) }))
      .filter((p) => p.ratio < MIN_RATIO[p.kind])
      .map(
        (p) =>
          `${p.fg} on ${p.bg} (${p.kind}, ${p.use}): ${p.ratio.toFixed(2)}:1, needs ${MIN_RATIO[p.kind]}:1`,
      );
    expect(failures).toEqual([]);
  });

  it('checks text, tier marks and the focus ring on every ground', () => {
    for (const ground of ['bg', 'surface']) {
      for (const fg of ['ink', 'muted', 'focus', 'violation', 'likely', 'review', 'resolved']) {
        expect(CONTRAST_PAIRS).toContainEqual(
          expect.objectContaining({ fg, bg: ground, kind: 'text' }),
        );
      }
      expect(CONTRAST_PAIRS).toContainEqual(
        expect.objectContaining({ fg: 'focus', bg: ground, kind: 'focus-ring' }),
      );
      expect(CONTRAST_PAIRS).toContainEqual(
        expect.objectContaining({ fg: 'line-strong', bg: ground, kind: 'non-text' }),
      );
    }
  });
});
