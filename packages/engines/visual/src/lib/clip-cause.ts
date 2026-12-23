/**
 * Which CSS declaration makes a box cut off its text, and how to fix it (WCAG techniques C35 and
 * C36 for text spacing; C28 and failure F69 for text resize; failure F102 for reflow). Pure: the engine reads the winning declarations from the browser (`matched-styles.ts`),
 * this module decides what to name.
 */

/** Properties that decide whether a box with hidden overflow can grow with its text. */
export const CLIP_PROPERTIES = [
  'height',
  'max-height',
  'width',
  'max-width',
  'white-space',
  'text-wrap-mode',
  'overflow',
  'overflow-x',
  'overflow-y',
] as const;
export type ClipProperty = (typeof CLIP_PROPERTIES)[number];

/** The declaration that wins the cascade for one property on one element. */
export interface DeclaredValue {
  value: string;
  important?: boolean;
  /** The rule's selector, or `style attribute`. */
  selector: string;
  /** Where the rule is: a style sheet file and line, or the page's own `<style>`. */
  source?: string;
  /**
   * The style sheet's full URL (the page's URL for its own `<style>`) and the 1-based line of the
   * declaration in what that URL serves, so a repo scan can map it to a file in the repo (#192).
   */
  sheet?: { url: string; line: number };
}

export type Declarations = Partial<Record<ClipProperty, DeclaredValue>>;

export interface NamedDeclaration extends DeclaredValue {
  property: ClipProperty;
}

export interface ClipCause {
  /** The declarations that fix the box's size and hide what doesn't fit, most important first. */
  declarations: NamedDeclaration[];
  /** A fix that names those declarations. */
  fix: string;
}

/** Sizes that follow the content, so they don't fix the box's size. */
const CONTENT_SIZES = new Set([
  'auto',
  'none',
  'initial',
  'inherit',
  'unset',
  'revert',
  'revert-layer',
  'min-content',
  'max-content',
  'fit-content',
]);

const isFixedSize = (v: string | undefined): boolean => {
  if (!v) return false;
  const value = v.trim().toLowerCase();
  return value !== '' && !CONTENT_SIZES.has(value) && !value.startsWith('fit-content');
};

const isNowrap = (v: string | undefined): boolean => {
  const value = (v ?? '').toLowerCase();
  return value.includes('nowrap') || value === 'pre';
};

const clips = (v: string | undefined): boolean => {
  const value = (v ?? '').toLowerCase();
  return value.includes('hidden') || value.includes('clip');
};

const named = (property: ClipProperty, d: DeclaredValue | undefined): NamedDeclaration[] =>
  d ? [{ property, ...d }] : [];

/**
 * What made the text run out of room, for the fix text: WCAG text spacing (1.4.12), text resize
 * (1.4.4) or the 320 CSS px reflow viewport (1.4.10).
 */
export type ClipChange = 'spacing' | 'resize' | 'reflow';

export interface ClipCauseOptions {
  /** Default `spacing`. */
  change?: ClipChange;
}

const growWidth = (why: string) => (property: string) =>
  `Size the box in em or let it grow (\`min-width\` instead of \`${property}\`), so it follows the text (${why}).`;

const FIX_TEXT: Record<
  ClipChange,
  {
    text: string;
    height: string;
    maxHeight: string;
    wrap: string;
    width: (property: string) => string;
  }
> = {
  spacing: {
    text: 'spaced-out text',
    height: 'WCAG technique C36',
    maxHeight: 'make it large enough for the text with WCAG spacing (WCAG technique C36)',
    wrap: 'Let the text wrap onto another line (remove `nowrap`), or leave room for wider letter and word spacing (WCAG technique C35).',
    width: growWidth('WCAG technique C36'),
  },
  resize: {
    text: 'enlarged text',
    height: 'WCAG failure F69',
    maxHeight: 'size it in em so it grows with the text (WCAG technique C28)',
    wrap: 'Let the text wrap onto another line (remove `nowrap`), so enlarged text stays inside the box (WCAG failure F69).',
    width: growWidth('WCAG technique C28'),
  },
  // At 320 px the text wraps onto more lines, so the box needs to grow in height, not width.
  reflow: {
    text: 'text as it wraps onto more lines at narrow widths',
    height: 'WCAG failure F102',
    maxHeight:
      'reset it in a media query for narrow screens, so the box grows with the text (WCAG failure F102)',
    wrap: 'Let the text wrap onto another line at narrow widths (remove `nowrap`, or reset it in a media query for narrow screens), so it stays inside the box at 320 CSS px.',
    width: (property) =>
      `Replace \`${property}\` with \`max-width: 100%\` and let the box grow in height, so the text fits a 320 CSS px screen (WCAG failure F102).`,
  },
};

/** `height: 1.2em` set by `.note` in styles.css line 14. */
export function describeDeclaration(d: NamedDeclaration): string {
  const where = d.selector === 'style attribute' ? 'the style attribute' : `\`${d.selector}\``;
  return `\`${d.property}: ${d.value}${d.important ? ' !important' : ''}\` (set by ${where}${d.source ? ` in ${d.source}` : ''})`;
}

/**
 * The declarations behind a box that cuts off its text on the axes that hide more (`hidden`, in
 * px), and a fix for them. Vertical clipping names a fixed `height` (else `max-height`);
 * horizontal clipping names `white-space: nowrap` (else a fixed `width` or `max-width`). The
 * `overflow` declaration that hides the rest comes last. Undefined when no declaration explains
 * it (the size comes from the layout, such as a grid track or a flex item that can't grow).
 */
export function clipCause(
  hidden: { x: number; y: number },
  declared: Declarations,
  options: ClipCauseOptions = {},
): ClipCause | undefined {
  const t = FIX_TEXT[options.change ?? 'spacing'];
  const sizes: NamedDeclaration[] = [];
  const fixes: string[] = [];
  if (hidden.y > 0) {
    if (isFixedSize(declared.height?.value)) {
      const d = named('height', declared.height)[0] as NamedDeclaration;
      sizes.push(d);
      fixes.push(
        `Replace \`height: ${d.value}\` with \`min-height: ${d.value}\`, so the box grows with the ${t.text} (${t.height}).`,
      );
    } else if (isFixedSize(declared['max-height']?.value)) {
      const d = named('max-height', declared['max-height'])[0] as NamedDeclaration;
      sizes.push(d);
      fixes.push(`Remove \`max-height: ${d.value}\`, or ${t.maxHeight}.`);
    }
  }
  if (hidden.x > 0) {
    const wrap = isNowrap(declared['white-space']?.value)
      ? named('white-space', declared['white-space'])
      : isNowrap(declared['text-wrap-mode']?.value)
        ? named('text-wrap-mode', declared['text-wrap-mode'])
        : [];
    sizes.push(...wrap);
    const width = isFixedSize(declared.width?.value)
      ? named('width', declared.width)
      : isFixedSize(declared['max-width']?.value)
        ? named('max-width', declared['max-width'])
        : [];
    sizes.push(...width);
    if (wrap.length) fixes.push(t.wrap);
    else if (width.length) fixes.push(t.width(width[0]?.property ?? 'width'));
  }
  if (!sizes.length) return undefined;
  // `overflow: hidden` also sets both longhands; name the shorthand when it is what was written.
  const longhand: ClipProperty = hidden.y > 0 ? 'overflow-y' : 'overflow-x';
  const lh = declared[longhand];
  const sh = declared.overflow;
  const sameRule = !!lh && !!sh && lh.selector === sh.selector && lh.source === sh.source;
  const overflow =
    sh && clips(sh.value) && (!lh || sameRule)
      ? named('overflow', sh)
      : lh && clips(lh.value)
        ? named(longhand, lh)
        : [];
  const declarations = [...sizes, ...overflow];
  const fix = `The text is cut off by ${declarations.map(describeDeclaration).join(' and ')}. ${fixes.join(' ')}`;
  return { declarations, fix };
}
