import type { RuleExplanation } from './explain.js';
import type { FixGuidance } from './fix.js';
import type { PatternExplanation } from './patterns.js';
import { scLabel, type ScRef } from './sc.js';
import type { CodeExample, FixtureLink, RuleEntry } from './types.js';
import type { VerifyPlan } from './verify.js';
import type { WcagLookup } from './wcag.js';

/**
 * Markdown renderings shared by the MCP server (tool text and resources) and the CLI
 * (`clear-a11y explain`). Every rendering names its WCAG success criteria with a link.
 */

const scLinks = (wcag: readonly ScRef[]) =>
  wcag.map((c) => `[${scLabel(c)}](${c.understanding})`).join(', ');

const fence = (ex: CodeExample) => {
  const ticks = ex.code.includes('```') ? '````' : '```';
  return `${ticks}${ex.lang}\n${ex.code}\n${ticks}`;
};

const fixtureList = (items: readonly FixtureLink[]) =>
  items.map((f) => `- [${f.path}](${f.url})`).join('\n');

/** "Correct pattern": the rule page's example with code when it has one, then the fixture pages. */
function correctPatternSection(
  example: string | undefined,
  fixtures: readonly FixtureLink[],
): string[] {
  if (!example && !fixtures.length) return [];
  const list = fixtures.length ? fixtureList(fixtures) : '';
  return [
    '## Correct pattern (no findings)',
    example
      ? `${example}${list ? `\n\nThis code is in the correct-pattern fixture, which produces no findings:\n\n${list}` : ''}`
      : list,
  ];
}

function verifySection(plan: VerifyPlan, retest?: string): string {
  return [
    '## How to verify the fix',
    ...(retest ? [retest] : []),
    plan.steps.map((s, i) => `${i + 1}. ${s}`).join('\n'),
    `> ${plan.note}`,
  ].join('\n\n');
}

export function renderRuleExplanation(e: RuleExplanation): string {
  const out = [
    `# ${e.title} (\`${e.id}\`)`,
    [
      `- WCAG: ${scLinks(e.wcag) || 'none'}`,
      `- Tier: \`${e.tier}\`${e.tierNote ? `. ${e.tierNote}` : ''}`,
      `- Engine: \`${e.engine}\` (${e.layer} layer)`,
      `- Rule page: ${e.docUrl}`,
    ].join('\n'),
    '## What it checks',
    e.whatItChecks,
    '## Why it matters',
    e.whyItMatters,
  ];
  if (e.tiers) out.push('## When it reports each tier', e.tiers);
  if (e.question) out.push('## Question to answer (needs-review)', e.question);
  out.push('## How to fix', e.howToFix);
  out.push(...correctPatternSection(e.correctPatternExample, e.correctPattern));
  if (e.barrierExamples.length) out.push('## Barrier examples', fixtureList(e.barrierExamples));
  out.push(verifySection(e.howToVerify, e.retest));
  if (e.limitations) out.push('## Limitations', e.limitations);
  if (e.furtherReading) out.push('## Further reading', e.furtherReading);
  out.push('## Links', e.links.map((l) => `- [${l.label}](${l.url})`).join('\n'));
  return out.join('\n\n');
}

export function renderWcagLookup(l: WcagLookup): string {
  if (!l.matches.length)
    return `No WCAG 2.2 success criterion matches "${l.query}". Try a number such as 2.4.7, a guideline prefix such as 2.4, or words from the title such as "focus visible".`;
  const out = [`# WCAG 2.2 lookup: ${l.query}`];
  for (const m of l.matches) {
    out.push(
      `## ${m.sc} ${m.title} (Level ${m.level})`,
      [
        `- Principle: ${m.principle}. Added in WCAG ${m.since}.${m.removed ? ' Obsolete and removed in WCAG 2.2.' : ''}`,
        `- What it requires: read the W3C Understanding document, ${m.understanding}`,
        `- Coverage: ${m.coverage.summary}`,
      ].join('\n'),
    );
    if (m.rules.length)
      out.push(
        m.rules.map((r) => `- \`${r.id}\` (${r.source}, \`${r.tier}\`): ${r.title}`).join('\n'),
      );
  }
  if (l.more) out.push(`${l.more} more match(es) not shown; narrow the query.`);
  out.push(`> ${l.note}`);
  return out.join('\n\n');
}

/** The rule that checks widget relationships (engine-widgets). */
const RELATIONSHIP_RULE = 'widgets/widget-relationships';

/** The relationship rules of a widget, each with the markup that gets it right. */
function renderRelationships(p: PatternExplanation): string {
  if (!p.relationships.length)
    return 'Clear A11Y checks no relationship attributes (`aria-controls`, `aria-haspopup`, `aria-activedescendant`) for this widget.';
  const items = p.relationships.map((r) => {
    const attrs = r.attributes.map((a) => `\`${a}\``).join(' with ');
    const roles = r.pointsAt.length ? ` (${r.pointsAt.map((x) => `\`${x}\``).join(', ')})` : '';
    return `- ${attrs} on ${r.on}${roles}, \`${r.tier}\` when wrong: ${r.expect}\n  Example: \`${r.example}\``;
  });
  return [
    `Checked by \`${RELATIONSHIP_RULE}\` (WCAG 4.1.2) in the markup, on the page as it loads and on a combobox with its popup open:`,
    items.join('\n'),
  ].join('\n\n');
}

export function renderPattern(p: PatternExplanation): string {
  return [
    `# ${p.title} keyboard contract (\`${p.kind}\`)`,
    [
      `- ARIA Authoring Practices pattern: ${p.apg}`,
      `- Detected from: ${p.roles.map((r) => `\`${r}\``).join(', ')}`,
      `- WCAG: ${scLinks(p.wcag)}`,
    ].join('\n'),
    '## What Clear A11Y presses and expects',
    p.checks
      .map(
        (c) =>
          `- ${c.keys.length ? `${c.keys.map((k) => `\`${k}\``).join(', ')}: ` : ''}${c.expect}`,
      )
      .join('\n'),
    '## What each relationship must point at',
    renderRelationships(p),
    '## Rules that report problems',
    p.rules.map((r) => `- [\`${r.id}\`](${r.docUrl}) (\`${r.tier}\`): ${r.title}`).join('\n'),
    ...(p.related.length
      ? [`Related patterns: ${p.related.map((r) => `\`${r}\``).join(', ')}.`]
      : []),
    `> This is what Clear A11Y tests, not the full pattern. Read the APG page for the complete keyboard interaction and roles. ${p.note}`,
  ].join('\n\n');
}

export interface FixRenderOptions {
  /** Wraps text quoted from the scanned page or repo (MCP marks it as untrusted). */
  quote?: (text: string) => string;
}

export function renderFixGuidance(g: FixGuidance, options: FixRenderOptions = {}): string {
  const quote = options.quote ?? ((t: string) => t);
  const loc = g.location;
  const src = loc.source
    ? `${loc.source.path ?? loc.source.file}:${loc.source.line}${loc.source.column !== undefined ? `:${loc.source.column}` : ''}`
    : undefined;
  const quoted = [
    `Element: ${loc.selector}${loc.role ? ` (role ${loc.role})` : ''}`,
    `Message: ${g.message}`,
    ...(loc.name ? [`Accessible name: ${loc.name}`] : []),
    ...(g.findingFix ? [`Finding's suggested fix: ${g.findingFix}`] : []),
    ...(g.question ? [`Question (yes/no): ${g.question}`] : []),
  ].join('\n');
  const out = [
    `# Fix guidance: ${g.ruleTitle} (\`${g.ruleId}\`)`,
    [
      `- Finding: \`${g.findingId}\` · tier \`${g.tier}\` · confidence ${g.confidence}`,
      `- WCAG: ${scLinks(g.wcag) || 'none'}`,
      `- Page: ${loc.page.url} · state ${loc.page.state} · viewport ${loc.page.viewport}`,
      ...(src
        ? [`- Source: ${src}${loc.source?.component ? ` (component ${loc.source.component})` : ''}`]
        : []),
      ...(g.docUrl
        ? [
            `- Rule page: ${g.docUrl}${g.guideRuleId ? ` (\`${g.guideRuleId}\`, which found the same barrier on this element)` : ''}`,
          ]
        : []),
    ].join('\n'),
    quote(quoted),
    '## Why it matters',
    g.whyItMatters,
    '## How to fix',
    g.howToFix,
  ];
  out.push(...correctPatternSection(g.correctPatternExample, g.correctPattern));
  out.push('## Steps', g.steps.map((s, i) => `${i + 1}. ${s}`).join('\n'));
  out.push(`> ${g.note}`);
  out.push('## Links', g.links.map((l) => `- [${l.label}](${l.url})`).join('\n'));
  return out.join('\n\n');
}

export function renderRuleList(
  rules: readonly RuleEntry[],
  page: { total: number; offset: number },
): string {
  if (!rules.length) return `No rules match (0 of ${page.total}).`;
  const head = `Rules ${page.offset + 1}-${page.offset + rules.length} of ${page.total}:`;
  return [
    head,
    rules
      .map(
        (r) =>
          `- \`${r.id}\` · ${r.title} · WCAG ${r.wcag.join(', ')} · \`${r.tier}\` · ${r.engine} · ${r.doc.url}`,
      )
      .join('\n'),
  ].join('\n\n');
}

// Re-exported for callers that render fenced examples themselves.
export { fence as renderCodeExample };
