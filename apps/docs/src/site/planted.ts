/**
 * The planted problems on the website's marketing pages (ADR 0033, #225), and the check that the
 * dogfood scan finds exactly them.
 *
 * The marketing pages carry a few real, common accessibility problems on purpose, so a visitor can
 * watch Clear A11Y find them. Each one is drawn from the Top 25 WCAG failures, keeps the page
 * usable by keyboard and screen reader, and is marked in its page's source with
 * `data-planted="<id>"` so nobody "fixes" it by accident.
 *
 * The dogfood test (test/dogfood.integration.test.ts) scans every page in DEMO_PAGES and compares
 * its findings with this list. It fails when a finding appears that isn't listed (an accidental
 * problem: fix it, never list it to make CI pass), when a listed finding is no longer found or is
 * found at another tier, and when a problem listed as not found starts being found. Every other
 * page of the site is held to zero findings of any tier.
 *
 * To add, change or remove a planted problem: change the page, change its entry here with its
 * reason, and say so in the pull request. Contributor guide: content/contributing/docs-site.md,
 * "Planted problems on the marketing pages".
 */

/** The three trust tiers a finding can carry (the Finding schema in @clear-a11y/core). */
export type PlantedTier = 'violation' | 'likely' | 'needs-review';

/** One finding a planted problem produces, or would produce once Clear A11Y can find it. */
export interface ExpectedFinding {
  ruleId: string;
  tier: PlantedTier;
  /** The target selector the finding carries. Planted elements get an id, so this is stable. */
  selector: string;
}

export interface PlantedProblem {
  /** Stable id, also the `data-planted` value on the planted element. */
  id: string;
  /** The page, as a path in src/site/pages.ts ('' is the home page). */
  page: string;
  /** WCAG success criteria it fails. */
  wcag: string[];
  /** Its rank in the Top 25 WCAG failures (content/blog/top-25-wcag-failures.md). */
  top25: number;
  /** What is wrong, in one plain sentence a visitor can check on the page. */
  what: string;
  /** Why it is here: the common failure it demonstrates. */
  why: string;
  /**
   * True when Clear A11Y finds it today. False for a problem a person finds and Clear A11Y doesn't
   * yet: its `findings` say which rule would report it, and the check fails if one appears, so
   * the list is updated the day detection catches up.
   */
  found: boolean;
  findings: ExpectedFinding[];
}

/**
 * The marketing pages of ADR 0033: the only pages allowed any finding, and only the ones listed
 * below. Adding a page here means amending ADR 0033.
 */
export const DEMO_PAGES: readonly string[] = [
  '',
  'why-it-matters/',
  'how-it-works/',
  'vision/',
  'what-we-believe/',
  'scan-this-page/',
];

export const PLANTED: readonly PlantedProblem[] = [
  {
    id: 'home-faint-text',
    page: '',
    wcag: ['1.4.3'],
    top25: 1,
    what: 'The line under the demo section, “Checked again on every deploy”, is faint grey text with too little contrast against its background.',
    why: 'Low-contrast text is the failure audits log most. Here it is a secondary line, so the page still reads without it.',
    found: true,
    findings: [
      { ruleId: 'static/color-contrast', tier: 'violation', selector: '#planted-home-faint-text' },
    ],
  },
  {
    id: 'home-learn-more',
    page: '',
    wcag: ['2.4.4'],
    top25: 5,
    what: 'Two links in the “Start today” section are both called “Learn more” but go to different guides.',
    why: 'Vague link text is one of the most common link failures. Screen reader users who list the links on a page hear “Learn more” twice and can’t tell them apart. The cards above them link to the same guides with clear names.',
    found: true,
    findings: [
      {
        ruleId: 'at/link-text-generic',
        tier: 'likely',
        selector: '#planted-home-learn-more-cli',
      },
      {
        ruleId: 'at/link-text-generic',
        tier: 'likely',
        selector: '#planted-home-learn-more-extension',
      },
    ],
  },
  {
    id: 'home-icon-link',
    page: '',
    wcag: ['2.4.4', '4.1.2'],
    top25: 2,
    what: 'The GitHub logo in the “Start today” section is a link with no name: a screen reader announces it as just “link”.',
    why: 'Icon-only links with no accessible name are among the most common name, role and value failures. The footer and the Vision page link to GitHub with clear text.',
    found: true,
    findings: [
      { ruleId: 'static/link-name', tier: 'violation', selector: '#planted-home-icon-link' },
    ],
  },
  {
    id: 'why-color-only-link',
    page: 'why-it-matters/',
    wcag: ['1.4.1'],
    top25: 14,
    what: 'The “NIST Planning Report 02-3” link in “Fixing late costs more” has no underline, and its color is too close to the text around it to tell it is a link.',
    why: 'A link shown by color alone is a common use-of-color failure. People who can’t tell the colors apart miss it. The link is still announced as a link and still works.',
    found: true,
    findings: [
      {
        ruleId: 'static/link-in-text-block',
        tier: 'violation',
        selector: '#planted-why-color-only-link',
      },
    ],
  },
  {
    id: 'why-gradient-text',
    page: 'why-it-matters/',
    wcag: ['1.4.3'],
    top25: 1,
    what: 'The “Start small” line near the end is white text on a light blue-to-green gradient, with far too little contrast.',
    why: 'Text over a gradient or an image is where rules scanners give up and ask a person: axe can’t compute the contrast, so it asks. Clear A11Y measures the real pixels and reports the failure. The line repeats advice the steps above already give.',
    found: true,
    findings: [
      {
        ruleId: 'visual/contrast-over-background',
        tier: 'violation',
        selector: '#planted-why-gradient-text',
      },
      {
        ruleId: 'static/color-contrast',
        tier: 'needs-review',
        selector: '#planted-why-gradient-text',
      },
    ],
  },
  {
    id: 'how-filename-alt',
    page: 'how-it-works/',
    wcag: ['1.1.1'],
    top25: 3,
    what: 'The pipeline picture has alt text, but it is a file name, “pipeline_diagram_v2.png”, not a description.',
    why: 'Alt text that is present but useless passes a rules scanner that only checks for alt. The numbered steps beside the picture say everything it shows.',
    found: true,
    findings: [
      {
        ruleId: 'at/alt-text-suspicious',
        tier: 'likely',
        selector: '#planted-how-filename-alt',
      },
    ],
  },
  {
    id: 'how-focus-hidden',
    page: 'how-it-works/',
    wcag: ['2.4.7'],
    top25: 6,
    what: 'The first link in the last section, “Architecture: engines, the runner and the Finding”, shows no focus indicator when you Tab to it.',
    why: 'Removing the focus outline is one of the most common keyboard failures, and only testing with the keyboard shows it. Every other link on the page keeps its focus ring.',
    found: true,
    findings: [
      {
        ruleId: 'keyboard/focus-not-visible',
        tier: 'violation',
        selector: '#planted-how-focus-hidden',
      },
    ],
  },
  {
    id: 'how-vague-heading',
    page: 'how-it-works/',
    wcag: ['2.4.6'],
    top25: 15,
    what: 'The last section’s heading, “More stuff.”, doesn’t say what the section holds: links to the documentation.',
    why: 'Headings that don’t describe their section are a failure a person spots at a glance. Telling a vague heading from a good one takes judgment, so only the opt-in AI judge can raise it, and the scan behind this page runs without an AI provider.',
    found: false,
    findings: [
      {
        ruleId: 'ai/descriptive-headings-labels',
        tier: 'likely',
        selector: '#planted-how-vague-heading',
      },
    ],
  },
  {
    id: 'vision-fake-heading',
    page: 'vision/',
    wcag: ['1.3.1'],
    top25: 4,
    what: '“Read this before quoting the numbers” looks like a heading, but it is a styled paragraph, so it doesn’t appear in a screen reader’s list of headings.',
    why: 'Headings that are only visual are a common info and relationships failure. The text is still read in order.',
    found: true,
    findings: [
      {
        ruleId: 'at/fake-heading',
        tier: 'needs-review',
        selector: '#planted-vision-fake-heading',
      },
    ],
  },
  {
    id: 'vision-faint-arrow',
    page: 'vision/',
    wcag: ['1.4.11'],
    top25: 9,
    what: 'The “back to top” arrow after the roadmap link is drawn in a grey too faint to find easily.',
    why: 'Faint icons and symbols are a common non-text contrast failure that rules scanners don’t measure. The arrow has a clear name for screen readers, and Home or the browser does the same job.',
    found: true,
    findings: [
      {
        ruleId: 'visual/symbol-contrast',
        tier: 'likely',
        selector: '#planted-vision-faint-arrow',
      },
    ],
  },
];

/** The findings the check compares: only the fields it reads from a Finding. */
export interface ScannedFinding {
  ruleId: string;
  tier: string;
  target: { selector: string };
}

export interface PlantedComparison {
  /** Findings on the page that no found planted problem lists. */
  unexpected: string[];
  /** Listed findings the scan didn't produce (the plant is gone, or detection regressed). */
  missing: string[];
  /** Findings of a problem listed as not found: detection caught up, so update the list. */
  nowFound: string[];
}

const key = (f: { ruleId: string; tier: string; selector: string }) =>
  `${f.tier} ${f.ruleId} ${f.selector}`;

/** The planted problems on one page. */
export const plantedOn = (page: string, planted: readonly PlantedProblem[] = PLANTED) =>
  planted.filter((p) => p.page === page);

/**
 * Compares one page's findings (every viewport and state together) with the problems planted on
 * it. An empty comparison means the scan found exactly what was planted.
 */
export function comparePlanted(
  page: string,
  findings: readonly ScannedFinding[],
  planted: readonly PlantedProblem[] = PLANTED,
): PlantedComparison {
  const onPage = plantedOn(page, planted);
  const expected = new Set(onPage.filter((p) => p.found).flatMap((p) => p.findings.map(key)));
  const notYet = new Set(onPage.filter((p) => !p.found).flatMap((p) => p.findings.map(key)));
  const seen = new Set(findings.map((f) => key({ ...f, selector: f.target.selector })));
  return {
    unexpected: [...seen].filter((k) => !expected.has(k) && !notYet.has(k)).sort(),
    missing: [...expected].filter((k) => !seen.has(k)).sort(),
    nowFound: [...notYet].filter((k) => seen.has(k)).sort(),
  };
}
