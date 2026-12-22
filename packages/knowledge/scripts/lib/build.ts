import { compareSc, layerOf, type RuleMeta, type Tier } from '@clear-a11y/core';
import type {
  CoverageSnapshot,
  FamilyEntry,
  FixtureLink,
  KnowledgeIndex,
  Link,
  PatternEntry,
  RuleEntry,
  RuleSections,
  ScCoverage,
} from '../../src/lib/types.ts';
import { axePageCatalogDrift } from '../../src/lib/axe-pages.ts';
import {
  absolutizeLinks,
  codeBlocks,
  docKey,
  fixtureLinks,
  headingKey,
  parseFrontmatter,
  splitSections,
  type LinkTargets,
  type Section,
} from './markdown.ts';

/** A Markdown file under docs/rules/. */
export interface RuleDocFile {
  /** Repo-relative path, e.g. "docs/rules/keyboard/keyboard-trap.md". */
  path: string;
  source: string;
}

/** One entry of packages/repo's lint rule map. */
export interface LintRuleInput {
  /** Lint rule id, e.g. "jsx-a11y/alt-text". Findings use "repo/<id>". */
  id: string;
  title: string;
  wcag: string[];
  tier: Tier;
  upgradesToViolation: boolean;
  message: string;
  fix: string;
  question?: string;
}

export interface AxeRuleInput {
  id: string;
  wcag: string[];
  helpUrl: string;
}

export interface ContractInput {
  kind: string;
  title: string;
  roles: readonly string[];
  apg: string;
  ruleIds: readonly string[];
  checks: readonly { keys: readonly string[]; expect: string }[];
  /** What widgets/widget-relationships checks for this widget (engine-widgets RELATIONSHIP_REQUIREMENTS). */
  relationships?: readonly {
    kind: string;
    attributes: readonly string[];
    on: string;
    pointsAt: readonly string[];
    expect: string;
    tier: 'violation' | 'likely';
    example: string;
  }[];
}

/** The rule that checks a widget contract's relationships. */
const RELATIONSHIP_RULE = 'widgets/widget-relationships';

/** The parts of bench-results/latest.json the index keeps. */
export interface BenchInput {
  /** Set by `bench:run -- --label=<name>`; a plain `bench:run` writes none. */
  label?: string;
  generatedAt: string;
  pages: number;
  recall: number;
  violation: { precision: number };
  bySc: Record<string, ScCoverage>;
  repo?: { bySc?: Record<string, ScCoverage> };
}

export interface BuildInput {
  /** Every registered engine rule (`allRules()` from @clear-a11y/runner). */
  rules: readonly RuleMeta[];
  /** AI judge rules (@clear-a11y/ai `rules`), documented together in docs/rules/ai/judges.md. */
  aiRules: readonly RuleMeta[];
  docs: readonly RuleDocFile[];
  lintRules: readonly LintRuleInput[];
  axeRules: readonly AxeRuleInput[];
  axeVersion: string;
  contracts: readonly ContractInput[];
  /** Barrier and correct-pattern files of the sample repos, by lint rule (`repoFixturePairs`). */
  repoFixtures?: readonly RepoFixtureInput[];
  bench: BenchInput;
  /** Docs site base URL, ending in "/". */
  docsUrl: string;
  /** Base URL for repo files online, ending in "/" (e.g. ".../blob/main/"). */
  repoUrl: string;
  /** Whether a repo-relative path exists (fixture link check). */
  exists(repoPath: string): boolean;
  /**
   * Reads a repo-relative file (an axe page's correct-pattern fixture), or undefined when it can't.
   * Without it, the check that a page's Correct pattern code is in its fixture is skipped.
   */
  readFile?(repoPath: string): string | undefined;
  /** Whether a WCAG success criterion exists in @clear-a11y/core's WCAG table. */
  isSc(sc: string): boolean;
}

/** A sample-repo file seeded with a lint rule's barrier, and its correct version when there is one. */
export interface RepoFixtureInput {
  /** Lint rule id without the `repo/` prefix, e.g. "jsx-a11y/alt-text". */
  rule: string;
  /** Repo-relative path of the barrier file, e.g. "fixtures/repos/react-sample/src/Card.tsx". */
  barrier: string;
  ok?: { path: string; code?: string };
}

/** The parts of a sample repo's `expected.json` that pairing needs. */
export interface RepoExpectedInput {
  repo: string;
  correctFiles?: readonly string[];
  issues: readonly { file?: string; rule?: string }[];
}

/** Largest correct-pattern file embedded in the index, in characters. */
export const MAX_FIXTURE_CODE = 4_000;

/**
 * Pairs each sample-repo issue with its correct-pattern file by the fixtures' naming convention:
 * the barrier in `src/Card.tsx`, the correct pattern in `src/CardOk.tsx` (listed in
 * `correctFiles`). Pure; the generator reads the code.
 */
export function repoFixturePairs(
  repos: readonly RepoExpectedInput[],
): { rule: string; barrier: string; ok?: string }[] {
  const out: { rule: string; barrier: string; ok?: string }[] = [];
  for (const r of [...repos].sort((a, b) => a.repo.localeCompare(b.repo))) {
    const correct = new Set(r.correctFiles ?? []);
    for (const issue of r.issues) {
      if (!issue.file || !issue.rule) continue;
      const m = /^(.*?)(\.[^./]+)$/.exec(issue.file);
      const okFile = m ? `${m[1]}Ok${m[2]}` : undefined;
      out.push({
        rule: issue.rule,
        barrier: `fixtures/repos/${r.repo}/${issue.file}`,
        ...(okFile && correct.has(okFile) ? { ok: `fixtures/repos/${r.repo}/${okFile}` } : {}),
      });
    }
  }
  return out;
}

/** Fixture links of one lint rule: up to three barriers and three correct patterns. */
function repoFixtureLinks(
  rule: string,
  input: readonly RepoFixtureInput[],
  fileUrl: (p: string) => string,
): FixtureLink[] {
  const barriers = new Map<string, FixtureLink>();
  const oks = new Map<string, FixtureLink>();
  for (const f of input) {
    if (f.rule !== rule) continue;
    if (barriers.size < 3 && !barriers.has(f.barrier))
      barriers.set(f.barrier, { path: f.barrier, url: fileUrl(f.barrier), kind: 'barrier' });
    if (f.ok && oks.size < 3 && !oks.has(f.ok.path))
      oks.set(f.ok.path, {
        path: f.ok.path,
        url: fileUrl(f.ok.path),
        kind: 'ok',
        ...(f.ok.code !== undefined && f.ok.code.length <= MAX_FIXTURE_CODE
          ? { code: f.ok.code }
          : {}),
      });
  }
  return [...barriers.values(), ...oks.values()];
}

export interface BuildOutput {
  index: KnowledgeIndex;
  /** Drift between rules, docs, WCAG and fixtures. The generator fails when this is non-empty. */
  errors: string[];
}

const FAMILY_DOCS = {
  static: 'docs/rules/static/index.md',
  repo: 'docs/rules/repo/index.md',
  ai: 'docs/rules/ai/judges.md',
} as const;

/** Which RuleSections field each doc heading feeds. */
const SECTION_FIELDS: Record<string, keyof RuleSections | 'examples'> = {
  'what it catches': 'whatItCatches',
  'who it affects': 'whoItAffects',
  'who they help': 'whoItAffects',
  'wcag and tier': 'tiers',
  tier: 'tiers',
  tiers: 'tiers',
  wcag: 'tiers',
  'how to fix': 'howToFix',
  "how it's detected": 'howDetected',
  "how it's measured": 'howDetected',
  measuring: 'howDetected',
  limitations: 'limitations',
  examples: 'examples',
  fixtures: 'examples',
  // Sections of our pages for axe-core rules (AXE_PAGE_SECTIONS).
  'correct pattern': 'correctPattern',
  retest: 'retest',
  'further reading': 'furtherReading',
};

/** Engine key for `--engines` / `scan_url { engines }`; null for repo lint (re-run a repo scan). */
export function engineKeyOf(engine: string): string | null {
  const layer = layerOf(engine);
  if (layer === 'repo') return null;
  if (layer === 'persona') return 'personas';
  // The runner's site pass (titles compared across pages) runs when engine-at does.
  if (layer === 'runner') return 'at';
  return layer;
}

/** Stable anchor for a lint rule row on the docs site ("jsx-a11y/alt-text" -> "jsx-a11y-alt-text"). */
export const lintAnchor = (id: string) => id.replace(/[^a-z0-9-]+/gi, '-').toLowerCase();

/** The lint plugin's own documentation page for a rule. */
export function lintRuleDocUrl(id: string): string | undefined {
  const [plugin, rule] = id.split('/');
  if (!rule) return undefined;
  if (plugin === 'jsx-a11y')
    return `https://github.com/jsx-eslint/eslint-plugin-jsx-a11y/blob/main/docs/rules/${rule}.md`;
  if (plugin === 'vuejs-accessibility')
    return `https://vue-a11y.github.io/eslint-plugin-vuejs-accessibility/rules/${rule}.html`;
  if (plugin === 'angular-template')
    return `https://github.com/angular-eslint/angular-eslint/blob/main/packages/eslint-plugin-template/docs/rules/${rule}.md`;
  // Svelte compiler warnings, by their Svelte 5 code.
  if (plugin === 'svelte') return `https://svelte.dev/docs/svelte/compiler-warnings#${rule}`;
  return undefined;
}

interface DocSection extends Section {
  /** The section as written (relative links), for fixture parsing. */
  raw: string;
}

interface ParsedDoc {
  path: string;
  key: string;
  data: Record<string, string | string[]>;
  title?: string;
  intro: string;
  sections: DocSection[];
}

function parseDoc(file: RuleDocFile, links: LinkTargets): ParsedDoc {
  const { data, body } = parseFrontmatter(file.source);
  const split = splitSections(body);
  const abs = (md: string) => absolutizeLinks(md, file.path, links);
  return {
    path: file.path,
    key: docKey(file.path),
    data,
    ...(split.title ? { title: split.title } : {}),
    intro: abs(split.intro),
    sections: split.sections.map((s) => ({ heading: s.heading, body: abs(s.body), raw: s.body })),
  };
}

function sectionsOf(doc: ParsedDoc): { sections: RuleSections; examples: string } {
  const sections: RuleSections = {};
  let examples = '';
  for (const s of doc.sections) {
    const field = SECTION_FIELDS[headingKey(s.heading)];
    if (!field || !s.body) continue;
    if (field === 'examples') {
      examples += `${s.raw}\n`;
      continue;
    }
    sections[field] = sections[field] ? `${sections[field]}\n\n${s.body}` : s.body;
  }
  return { sections, examples };
}

/**
 * Sections every axe rule page (`docs/rules/static/<axe-id>.md`) has. See
 * CONTRIBUTING.md, "Writing a page for an axe-core rule".
 */
export const AXE_PAGE_SECTIONS = [
  'What it catches',
  'Who it affects',
  'How to fix',
  'Correct pattern',
  'Retest',
  'Examples',
  'Further reading',
] as const;

const collapse = (code: string) => code.replace(/\s+/g, ' ').trim();

/**
 * Checks the pages we write for axe-core rules: `docs/rules/static/<axe-id>.md` with `axe: <axe-id>`
 * in the frontmatter. The id must be one the static layer runs (`axeRuleCatalog()`), the page has
 * every section in AXE_PAGE_SECTIONS, its Examples link a correct-pattern fixture that exists, and
 * each code block under "Correct pattern" is in that fixture (so the fixture proves the example).
 * The static overview page (docs/rules/static/index.md) links every axe page. The page's `wcag`
 * and its Deque link must match the installed axe-core (axePageCatalogDrift), so an upgrade that
 * changes or removes the rule fails the build. Returns the pages of rules the static layer runs,
 * by axe id, for their entries in the index.
 */
function checkAxePages(
  docs: readonly ParsedDoc[],
  input: BuildInput,
  fileUrl: (p: string) => string,
  errors: string[],
): Map<string, ParsedDoc> {
  const pages = new Map<string, ParsedDoc>();
  const known = new Map(input.axeRules.map((r) => [r.id, r]));
  const sourceOf = new Map(input.docs.map((d) => [d.path, d.source]));
  const overview = input.docs.find((d) => d.path === FAMILY_DOCS.static)?.source ?? '';
  for (const doc of docs) {
    const file = /^docs\/rules\/static\/([^/]+)\.md$/.exec(doc.path)?.[1];
    const inStatic = file !== undefined && doc.path !== FAMILY_DOCS.static;
    const axe = doc.data['axe'];
    if (axe === undefined) {
      // A page whose id is static/<file> documents one of our own static engine rules, not an axe rule.
      if (inStatic && doc.data['id'] !== `static/${file}`)
        errors.push(
          `${doc.path}: a page in docs/rules/static/ documents an axe-core rule, so its frontmatter needs "axe: ${file}".`,
        );
      continue;
    }
    if (!inStatic) {
      errors.push(
        `${doc.path} has "axe" in its frontmatter, but axe rule pages live at docs/rules/static/<axe-id>.md.`,
      );
      continue;
    }
    if (axe !== file) {
      errors.push(
        `${doc.path}: frontmatter "axe: ${String(axe)}" must match the file name (${file}).`,
      );
      continue;
    }
    const rule = known.get(file);
    if (!rule)
      errors.push(
        `${doc.path}: axe-core ${input.axeVersion} has no rule "${file}" among the rules the static layer runs (axeRuleCatalog()). Rename the page to a rule id from the catalog, or delete it.`,
      );
    else {
      pages.set(file, doc);
      errors.push(
        ...axePageCatalogDrift(
          { path: doc.path, wcag: doc.data['wcag'], markdown: sourceOf.get(doc.path) ?? '' },
          rule,
          input.axeVersion,
        ),
      );
    }
    if (doc.data['tier'] !== undefined)
      errors.push(
        `${doc.path}: axe rule pages have no "tier" in their frontmatter (axe findings are violation, or needs-review when axe is unsure).`,
      );
    for (const key of ['title', 'wcag'])
      if (doc.data[key] === undefined || doc.data[key]?.length === 0)
        errors.push(`${doc.path}: the frontmatter needs "${key}".`);
    const byHeading = new Map(doc.sections.map((s) => [headingKey(s.heading), s]));
    for (const heading of AXE_PAGE_SECTIONS)
      if (!byHeading.get(headingKey(heading))?.body)
        errors.push(`${doc.path} has no "${heading}" section.`);
    const fixtures = fixtureLinks(byHeading.get('examples')?.raw ?? '', doc.path, fileUrl);
    for (const f of fixtures)
      if (!input.exists(f.path)) errors.push(`${doc.path}: fixture link ${f.path} does not exist.`);
    const oks = fixtures.filter((f) => f.kind === 'ok' && input.exists(f.path));
    if (!fixtures.some((f) => f.kind === 'ok'))
      errors.push(`${doc.path}: the Examples section links no correct-pattern fixture.`);
    if (!overview.includes(`](${file}.md)`))
      errors.push(
        `${FAMILY_DOCS.static} does not link ${doc.path}: add it to the "Pages so far" list.`,
      );
    const examples = codeBlocks(byHeading.get('correct pattern')?.raw ?? '');
    if (byHeading.get('correct pattern')?.body && examples.length === 0)
      errors.push(`${doc.path}: the "Correct pattern" section has no code block.`);
    if (!input.readFile || oks.length === 0) continue;
    const okCode = oks.map((f) => collapse(input.readFile?.(f.path) ?? ''));
    examples.forEach((block, i) => {
      if (!okCode.some((code) => code.includes(collapse(block.code))))
        errors.push(
          `${doc.path}: code block ${i + 1} under "Correct pattern" is not in its correct-pattern fixture (${oks.map((f) => f.path).join(', ')}). Put the example in the fixture, so the fixture proves it produces no finding.`,
        );
    });
  }
  return pages;
}

const firstParagraphs = (markdown: string, count: number) =>
  markdown
    .split(/\n{2,}/)
    .filter((p) => p.trim() && !p.trimStart().startsWith('|'))
    .slice(0, count)
    .join('\n\n');

/** Markdown inline syntax removed: links keep their text, code spans and emphasis their content. */
export const plainText = (markdown: string): string =>
  markdown
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^\w*])[*_]([^*_\s][^*_]*?)[*_](?![\w*])/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * A one-paragraph plain-text summary of a page section, for an axe entry's `description` and `fix`
 * (shown as plain text, for example in the HTML report): the first prose paragraph (not a code
 * block, list, table or quote), without a trailing sentence that only introduces a list.
 */
export function summaryOf(markdown: string): string {
  const para =
    markdown
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .find((p) => p && !/^(```|~~~|[-*+] |\d+\. |\||>|#)/.test(p)) ?? '';
  const text = plainText(para);
  if (!text.endsWith(':')) return text;
  const cut = text.lastIndexOf('. ', text.length - 1);
  return cut > 0 ? text.slice(0, cut + 1) : text.replace(/:$/, '.');
}

const sortedSc = (scs: Iterable<string>) => [...new Set(scs)].sort(compareSc);

const AXE_TIER_NOTE =
  'violation when axe-core is certain; needs-review (with a yes/no question) when axe reports the element as incomplete.';

const AI_TIER_NOTE =
  'AI findings are likely or needs-review, never violation. The AI layer is off by default and needs a model provider you configure; the MCP server never calls a model.';

/** Builds the knowledge index and reports drift. Pure: all I/O is in the inputs. */
export function buildIndex(input: BuildInput): BuildOutput {
  const errors: string[] = [];
  const fileUrl = (p: string) => `${input.repoUrl}${p}`;
  const ruleUrl = (id: string) => `${input.docsUrl}reference/rules/${id}/`;
  const ruleDocKeys = new Set(input.docs.map((d) => docKey(d.path)));
  const links: LinkTargets = {
    file: fileUrl,
    ruleDoc: (p) =>
      p.startsWith('docs/rules/') && ruleDocKeys.has(docKey(p)) ? ruleUrl(docKey(p)) : undefined,
  };
  const docs = input.docs.map((d) => parseDoc(d, links));
  const docsByKey = new Map(docs.map((d) => [d.key, d]));
  const checkFixtures = (entry: RuleEntry) => {
    for (const f of entry.fixtures)
      if (!input.exists(f.path))
        errors.push(`${entry.doc.path}: fixture link ${f.path} does not exist.`);
  };
  const checkSc = (id: string, wcag: readonly string[]) => {
    for (const sc of wcag)
      if (!input.isSc(sc))
        errors.push(`Rule ${id} references WCAG ${sc}, which is not in wcag.ts.`);
  };

  // 1. Engine rules: one doc page each. AI judges' rules can be listed in `rules` too (the
  // runner's allRules() includes them); they are indexed once, in the AI section below.
  const aiIds = new Set(input.aiRules.map((r) => r.id));
  const ids = new Set([...input.rules, ...input.aiRules].map((r) => r.id));
  const entries: RuleEntry[] = [];
  for (const rule of input.rules) {
    if (aiIds.has(rule.id)) continue;
    checkSc(rule.id, rule.wcag);
    const doc = docsByKey.get(rule.id);
    if (!doc || doc.data['tier'] === undefined) {
      errors.push(
        doc
          ? `${doc.path} documents rule ${rule.id} but its frontmatter has no tier.`
          : `Rule ${rule.id} has no documentation page: create docs/rules/${rule.id}.md.`,
      );
      continue;
    }
    const { sections, examples } = sectionsOf(doc);
    if (!sections.howToFix) errors.push(`${doc.path} has no "How to fix" section.`);
    const entry: RuleEntry = {
      id: rule.id,
      source: 'engine',
      engine: rule.engine,
      layer: layerOf(rule.engine),
      engineKey: engineKeyOf(rule.engine),
      title: rule.title,
      description: rule.description,
      wcag: sortedSc(rule.wcag),
      tier: rule.tier,
      fix: rule.fix,
      doc: { path: doc.path, url: ruleUrl(rule.id), shared: false },
      sections,
      codeExamples: sections.howToFix ? codeBlocks(sections.howToFix) : [],
      fixtures: fixtureLinks(examples, doc.path, fileUrl),
      links: [],
    };
    if (!entry.fixtures.some((f) => f.kind === 'ok'))
      errors.push(`${doc.path}: the Examples section links no correct-pattern fixture.`);
    checkFixtures(entry);
    entries.push(entry);
  }
  // Axe rule pages (`axe:` in the frontmatter) are checked in checkAxePages.
  for (const doc of docs)
    if (doc.data['tier'] !== undefined && doc.data['axe'] === undefined && !ids.has(doc.key))
      errors.push(`${doc.path} documents a rule, but no registered rule has the id ${doc.key}.`);

  // 2. Families that share an overview page.
  const families: FamilyEntry[] = [];
  const familyDoc = (id: keyof typeof FAMILY_DOCS, title: string) => {
    const doc = docs.find((d) => d.path === FAMILY_DOCS[id]);
    if (!doc) {
      errors.push(`${FAMILY_DOCS[id]} is missing.`);
      return undefined;
    }
    families.push({
      id,
      title: doc.title ?? title,
      doc: { path: doc.path, url: ruleUrl(doc.key) },
      summary: firstParagraphs(doc.intro, 2),
    });
    return doc;
  };

  // AI judges: a shared page with a table row per judge, and optionally a page of their own.
  const aiDoc = familyDoc('ai', 'AI judges');
  if (aiDoc) {
    const { sections: aiSections, examples } = sectionsOf(aiDoc);
    const fixtures = fixtureLinks(examples, aiDoc.path, fileUrl);
    const table = aiDoc.intro.split('\n');
    for (const rule of input.aiRules) {
      checkSc(rule.id, rule.wcag);
      const row = table.find((l) => l.startsWith(`| \`${rule.id}\``));
      if (!row) errors.push(`${aiDoc.path} has no table row for ${rule.id}.`);
      const cells = (row ?? '').split('|').map((c) => c.trim());
      const own = docsByKey.get(rule.id);
      if (own && own.data['tier'] !== undefined) {
        // The judge's own page: its sections and examples, plus the shared page's correct
        // patterns when it links none of its own.
        const { sections: ownSections, examples: ownExamples } = sectionsOf(own);
        const ownFixtures = fixtureLinks(ownExamples, own.path, fileUrl);
        const howToFix = ownSections.howToFix ?? rule.fix;
        const entry: RuleEntry = {
          id: rule.id,
          source: 'ai',
          engine: rule.engine,
          layer: 'ai',
          engineKey: 'ai',
          title: rule.title,
          description: rule.description,
          wcag: sortedSc(rule.wcag),
          tier: rule.tier,
          tierNote: AI_TIER_NOTE,
          fix: rule.fix,
          doc: { path: own.path, url: ruleUrl(rule.id), shared: false },
          sections: {
            ...(cells[3] ? { whatItCatches: `Candidates: ${cells[3]}` } : {}),
            ...(aiSections.whoItAffects ? { whoItAffects: aiSections.whoItAffects } : {}),
            ...ownSections,
            howToFix,
          },
          codeExamples: ownSections.howToFix ? codeBlocks(ownSections.howToFix) : [],
          fixtures: ownFixtures.some((f) => f.kind === 'ok')
            ? ownFixtures
            : [...ownFixtures, ...fixtures.filter((f) => f.kind === 'ok')],
          links: [],
        };
        checkFixtures(entry);
        entries.push(entry);
        continue;
      }
      const entry: RuleEntry = {
        id: rule.id,
        source: 'ai',
        engine: rule.engine,
        layer: 'ai',
        engineKey: 'ai',
        title: rule.title,
        description: rule.description,
        wcag: sortedSc(rule.wcag),
        tier: rule.tier,
        tierNote: AI_TIER_NOTE,
        fix: rule.fix,
        doc: { path: aiDoc.path, url: ruleUrl(aiDoc.key), shared: true },
        sections: {
          ...(cells[3] ? { whatItCatches: `Candidates: ${cells[3]}` } : {}),
          ...(aiSections.whoItAffects ? { whoItAffects: aiSections.whoItAffects } : {}),
          howToFix: rule.fix,
        },
        codeExamples: [],
        fixtures,
        links: [],
      };
      checkFixtures(entry);
      entries.push(entry);
    }
  }

  // Our own pages for axe-core rules: checked here, then used for their rules' entries below.
  const axePages = checkAxePages(docs, input, fileUrl, errors);

  // axe-core rules (static layer): our page when we wrote one, else facts and a link to Deque
  // University (never Deque's prose). Either way the Deque link stays in `links`.
  const staticDoc = familyDoc('static', 'Static rules (axe-core)');
  if (staticDoc) {
    for (const axe of input.axeRules) {
      const id = `static/${axe.id}`;
      checkSc(id, axe.wcag);
      const wcag = sortedSc(axe.wcag);
      const deque: Link = {
        label: `Deque University: ${axe.id} (axe-core ${input.axeVersion})`,
        url: axe.helpUrl,
      };
      const page = axePages.get(axe.id);
      if (page) {
        const { sections, examples } = sectionsOf(page);
        entries.push({
          id,
          source: 'axe',
          engine: 'engine-static',
          layer: 'static',
          engineKey: 'static',
          title: String(page.data['title'] ?? page.title ?? `axe-core rule ${axe.id}`),
          description: summaryOf(sections.whatItCatches ?? ''),
          wcag,
          tier: 'violation',
          tierNote: AXE_TIER_NOTE,
          fix: summaryOf(sections.howToFix ?? ''),
          doc: { path: page.path, url: ruleUrl(id), shared: false },
          sections,
          codeExamples: [
            ...codeBlocks(sections.howToFix ?? ''),
            ...codeBlocks(sections.correctPattern ?? ''),
          ],
          fixtures: fixtureLinks(examples, page.path, fileUrl),
          links: [deque],
        });
        continue;
      }
      entries.push({
        id,
        source: 'axe',
        engine: 'engine-static',
        layer: 'static',
        engineKey: 'static',
        title: `axe-core rule ${axe.id}`,
        description: `The axe-core rule "${axe.id}", run by the static layer on every page and state. It maps to WCAG ${wcag.join(', ')}. What it checks is described on Deque University (linked).`,
        wcag,
        tier: 'violation',
        tierNote: AXE_TIER_NOTE,
        fix: `Each finding's fix text carries axe-core's summary for that element. The rule page on Deque University explains the check and how to fix it: ${axe.helpUrl}`,
        doc: { path: staticDoc.path, url: ruleUrl(staticDoc.key), shared: true },
        sections: {},
        codeExamples: [],
        fixtures: [],
        links: [deque],
      });
    }
  }

  // Repo lint rules: their mapping table is the source of truth.
  const repoDoc = familyDoc('repo', 'Repo rules (static source lint)');
  if (repoDoc) {
    for (const lint of input.lintRules) {
      const id = `repo/${lint.id}`;
      checkSc(id, lint.wcag);
      const pluginDoc = lintRuleDocUrl(lint.id);
      const extra: Link[] = pluginDoc
        ? [{ label: `Lint rule docs: ${lint.id}`, url: pluginDoc }]
        : [];
      const entry: RuleEntry = {
        id,
        source: 'lint',
        engine: 'repo-eslint',
        layer: 'repo',
        engineKey: null,
        title: lint.title,
        description: lint.message,
        wcag: sortedSc(lint.wcag),
        tier: lint.tier,
        ...(lint.upgradesToViolation
          ? {
              tierNote:
                'violation when the source is unambiguous (a literal DOM element without spread props); otherwise likely.',
            }
          : {}),
        fix: lint.fix,
        ...(lint.question ? { question: lint.question } : {}),
        doc: {
          path: repoDoc.path,
          url: `${input.docsUrl}reference/rules/repo/lint-rules/#${lintAnchor(lint.id)}`,
          shared: true,
        },
        sections: { whatItCatches: lint.message, howToFix: lint.fix },
        codeExamples: [],
        fixtures: repoFixtureLinks(lint.id, input.repoFixtures ?? [], fileUrl),
        links: extra,
      };
      entries.push(entry);
      checkFixtures(entry);
    }
  }

  // 3. Widget keyboard contracts.
  const byId = new Map(entries.map((e) => [e.id, e]));
  const patterns: PatternEntry[] = input.contracts.map((c) => {
    for (const id of c.ruleIds)
      if (!byId.has(id)) errors.push(`Keyboard contract ${c.kind} names unknown rule ${id}.`);
    if (c.relationships?.length && !c.ruleIds.includes(RELATIONSHIP_RULE))
      errors.push(
        `Keyboard contract ${c.kind} lists relationships but not ${RELATIONSHIP_RULE}, the rule that checks them.`,
      );
    return {
      kind: c.kind,
      title: c.title,
      roles: [...c.roles],
      apg: c.apg,
      ruleIds: [...c.ruleIds],
      wcag: sortedSc(c.ruleIds.flatMap((id) => byId.get(id)?.wcag ?? [])),
      checks: c.checks.map((k) => ({ keys: [...k.keys], expect: k.expect })),
      relationships: (c.relationships ?? []).map((r) => ({
        attributes: [...r.attributes],
        on: r.on,
        pointsAt: [...r.pointsAt],
        expect: r.expect,
        tier: r.tier,
        kind: r.kind,
        example: r.example,
      })),
    };
  });

  // 4. Benchmark coverage snapshot.
  const coverage: CoverageSnapshot = {
    label: input.bench.label ?? 'latest',
    generatedAt: input.bench.generatedAt,
    pages: input.bench.pages,
    recall: input.bench.recall,
    violationPrecision: input.bench.violation.precision,
    bySc: input.bench.bySc,
    repoBySc: input.bench.repo?.bySc ?? {},
  };

  const seen = new Set<string>();
  for (const e of entries) {
    if (seen.has(e.id)) errors.push(`Duplicate rule id ${e.id} in the knowledge index.`);
    seen.add(e.id);
  }

  return {
    index: {
      schemaVersion: 1,
      docsUrl: input.docsUrl,
      repoUrl: input.repoUrl,
      axeVersion: input.axeVersion,
      rules: entries.sort((a, b) => a.id.localeCompare(b.id)),
      families: families.sort((a, b) => a.id.localeCompare(b.id)),
      patterns,
      coverage,
    },
    errors,
  };
}
