// Builds fixtures/expected/external/<source>.json from each vendored source's OWN published issue
// list (never from Clear A11Y output). Run: node fixtures/scripts/external-expected.mjs
// The fixtures test rebuilds in memory and fails when the checked-in files drift.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '..');
export const EXTERNAL_DIR = join(FIXTURES, 'external');
export const EXTERNAL_EXPECTED_DIR = join(FIXTURES, 'expected', 'external');

/**
 * The layer we expect to catch an issue, by its primary success criterion. Frozen table: the most
 * common layer for that criterion in the seeded fixtures, except 1.1.1 (static, because the seeded
 * pages over-represent AI alt-text quality cases). It labels issues for "recall by layer" only;
 * which layer actually found an issue is reported separately ("found by").
 */
export const LAYER_BY_SC = {
  '1.1.1': 'static',
  '1.2.1': 'at',
  '1.2.2': 'at',
  '1.2.3': 'at',
  '1.2.4': 'at',
  '1.2.5': 'at',
  '1.3.1': 'at',
  '1.3.2': 'at',
  '1.3.3': 'ai',
  '1.3.4': 'visual',
  '1.3.5': 'at',
  '1.4.1': 'static',
  '1.4.2': 'at',
  '1.4.3': 'visual',
  '1.4.4': 'visual',
  '1.4.5': 'ai',
  '1.4.10': 'visual',
  '1.4.11': 'visual',
  '1.4.12': 'visual',
  '1.4.13': 'visual',
  '2.1.1': 'keyboard',
  '2.1.2': 'keyboard',
  '2.1.4': 'at',
  '2.2.1': 'static',
  '2.2.2': 'visual',
  '2.3.1': 'visual',
  '2.4.1': 'keyboard',
  '2.4.2': 'static',
  '2.4.3': 'keyboard',
  '2.4.4': 'ai',
  '2.4.5': 'at',
  '2.4.6': 'ai',
  '2.4.7': 'keyboard',
  '2.4.11': 'keyboard',
  '2.5.1': 'at',
  '2.5.2': 'at',
  '2.5.3': 'voice',
  '2.5.4': 'at',
  '2.5.7': 'at',
  '2.5.8': 'visual',
  '3.1.1': 'static',
  '3.1.2': 'ai',
  '3.2.1': 'keyboard',
  '3.2.2': 'states',
  '3.2.3': 'at',
  '3.2.4': 'at',
  '3.2.6': 'at',
  '3.3.1': 'states',
  '3.3.2': 'at',
  '3.3.3': 'ai',
  '3.3.4': 'states',
  '3.3.7': 'states',
  '3.3.8': 'at',
  '4.1.2': 'at',
  '4.1.3': 'at',
};

/** WCAG 2.2 Level AAA criteria: outside Clear A11Y's A/AA scope. */
export const AAA = new Set([
  '1.2.6',
  '1.2.7',
  '1.2.8',
  '1.2.9',
  '1.3.6',
  '1.4.6',
  '1.4.7',
  '1.4.8',
  '1.4.9',
  '2.1.3',
  '2.2.3',
  '2.2.4',
  '2.2.5',
  '2.2.6',
  '2.3.2',
  '2.3.3',
  '2.4.8',
  '2.4.9',
  '2.4.10',
  '2.4.12',
  '2.4.13',
  '2.5.5',
  '2.5.6',
  '3.1.3',
  '3.1.4',
  '3.1.5',
  '3.1.6',
  '3.2.5',
  '3.3.5',
  '3.3.6',
  '3.3.9',
]);
/** Obsolete and removed in WCAG 2.2. */
const OBSOLETE = new Set(['4.1.1']);

const layerOf = (sc) => {
  const layer = LAYER_BY_SC[sc];
  if (!layer) throw new Error(`no expected layer for SC ${sc}: add it to LAYER_BY_SC`);
  return layer;
};
const readJson = (file) => JSON.parse(readFileSync(file, 'utf-8'));
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const decode = (s) =>
  s
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&'); // last, so "&amp;lt;" stays "&lt;"
const text = (html) =>
  decode(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
const titleOf = (file) => {
  const m = /<title>([\s\S]*?)<\/title>/i.exec(readFileSync(file, 'utf-8'));
  return m && text(m[1]) ? text(m[1]) : '(no title)';
};
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

// ---------------------------------------------------------------------------------------------
// alphagov/accessibility-tool-audit: one barrier per test page; tests.json is the published list.
// ---------------------------------------------------------------------------------------------
export function buildAlphagov(dir = join(EXTERNAL_DIR, 'alphagov')) {
  const site = join(dir, 'site');
  const tests = readJson(join(dir, 'tests.json'));
  const map = readJson(join(dir, 'wcag-map.json'));
  const files = readdirSync(join(site, 'tests'));
  const byNorm = new Map(files.map((f) => [norm(f.replace(/\.html$/, '')), f]));
  const LIST = 'https://alphagov.github.io/accessibility-tool-audit/test-cases.html';
  const pages = new Map();
  const excluded = [];
  for (const [category, items] of Object.entries(tests)) {
    for (const name of Object.keys(items)) {
      const entry = map[category]?.[name];
      if (!entry) throw new Error(`alphagov: no wcag-map.json entry for "${category}" / "${name}"`);
      const file = byNorm.get(norm(`${category} ${name}`));
      if (!file) throw new Error(`alphagov: no test page for "${category}" / "${name}"`);
      const anchor = file.replace(/\.html$/, '');
      const source = `${LIST}#${anchor}`;
      const item = `${category}: ${name}`;
      if (entry.outOfScope) {
        excluded.push({ item, reason: entry.outOfScope, source });
        continue;
      }
      const wcag = entry.wcag;
      for (const sc of wcag)
        if (AAA.has(sc) || OBSOLETE.has(sc)) throw new Error(`alphagov: ${item} maps to ${sc}`);
      const page = entry.page ?? `tests/${file}`;
      if (!existsSync(join(site, page))) throw new Error(`alphagov: missing page ${page}`);
      const p = pages.get(page) ?? {
        page,
        title: titleOf(join(site, page)),
        correctPattern: false,
        issues: [],
        source,
      };
      // Real barriers the page has but the source doesn't list, each checked by a person: the
      // page is scored on every A/AA criterion except theirs, so a finding that cites only those
      // counts as outside the source's scope instead of as a false positive.
      if (entry.unlisted) {
        const unlisted = new Set(entry.unlisted.flatMap((u) => u.wcag));
        for (const sc of unlisted) layerOf(sc);
        for (const u of entry.unlisted)
          if (!u.selector || !(u.checked?.length > 20))
            throw new Error(`alphagov: ${item} unlisted barrier needs a selector and a check note`);
        p.scope = Object.keys(LAYER_BY_SC).filter((sc) => !unlisted.has(sc));
      }
      p.issues.push({
        id: `alphagov/${anchor}`,
        wcag,
        selector: '*',
        layer: layerOf(wcag[0]),
        description: `${item}${entry.note ? ` (${entry.note})` : ''}`,
        source,
        ...(entry.kind ? { kind: entry.kind } : {}),
      });
      pages.set(page, p);
    }
  }
  return {
    source: {
      id: 'alphagov',
      name: 'GDS accessibility tool audit test pages',
      url: 'https://github.com/alphagov/accessibility-tool-audit',
      issueList: LIST,
      license: 'MIT',
      licenseFile: 'LICENSE',
      version: 'e9e46115caf55f07a9302a5ee187687870510a09',
      retrieved: '2026-12-05',
      siteDir: 'site',
      method:
        'Each GDS test page holds one barrier. tests.json names it; we mapped each name to the WCAG 2.2 A/AA criteria an auditor would log (wcag-map.json) and list the rest as excluded with a reason. Every finding on a scored page counts.',
    },
    pages: [...pages.values()].sort((a, b) => a.page.localeCompare(b.page)),
    excluded,
  };
}

// ---------------------------------------------------------------------------------------------
// W3C WAI Before and After Demonstration: the published WCAG 2.0 evaluation report of each page.
// ---------------------------------------------------------------------------------------------
export function parseBadReport(html) {
  const rows = [
    ...html.matchAll(/<tr class="(criterion|evaluation) (pass|fail)[^"]*">([\s\S]*?)<\/tr>/g),
  ];
  const out = [];
  let current;
  for (const [, kind, status, body] of rows) {
    if (kind === 'criterion') {
      const sc = /<td>(\d\.\d+\.\d+)<\/td>/.exec(body)?.[1];
      if (!sc) continue;
      current = {
        sc,
        level: /\(Level (A+)\)/.exec(body)?.[1] ?? '?',
        name: text(/<th>([\s\S]*?)<\/th>/.exec(body)?.[1] ?? ''),
        status,
        failures: [],
      };
      out.push(current);
    } else if (current && status === 'fail') {
      for (const [, li] of body.matchAll(/<li>([\s\S]*?)<\/li>/g)) current.failures.push(text(li));
    }
  }
  return out;
}

/**
 * The kind (split recall, RECALL_KINDS in packages/core/src/expected.ts) of a BAD report's failed
 * criterion, when the benchmark splits that criterion by kind. The report's 4.1.2 entry is the
 * same on all four "before" pages: F68 (a field with no programmatic label) and F89 (an image link
 * with null alt, so the link has no name) are missing names; F79 (focus state not exposed) is a
 * state. It is one page-level issue that any 4.1.2 finding on the page matches, so it takes the
 * kind two of its three failures share: `name`.
 */
export const BAD_KINDS = { '4.1.2': 'name' };

export function buildBad(dir = join(EXTERNAL_DIR, 'w3c-bad')) {
  const site = join(dir, 'site');
  const base = 'WAI/demos/bad';
  const pages = [];
  const excluded = [];
  for (const version of ['before', 'after']) {
    for (const name of ['home', 'news', 'tickets', 'survey']) {
      const page = `${base}/${version}/${name}.html`;
      const reportUrl = `https://www.w3.org/${base}/${version}/reports/${name}.html`;
      const report = parseBadReport(
        readFileSync(join(site, base, version, 'reports', `${name}.html`), 'utf-8'),
      );
      if (report.length < 60) throw new Error(`w3c-bad: ${page} report has ${report.length} rows`);
      const scope = report.filter((r) => r.level !== 'AAA' && !OBSOLETE.has(r.sc)).map((r) => r.sc);
      const issues = [];
      for (const r of report.filter((x) => x.status === 'fail')) {
        if (r.level === 'AAA' || OBSOLETE.has(r.sc)) {
          excluded.push({
            item: `${page}: ${r.sc} ${r.name}`,
            reason: OBSOLETE.has(r.sc)
              ? 'WCAG 4.1.1 Parsing is obsolete in WCAG 2.2.'
              : `Level AAA (${r.sc}); Clear A11Y targets A and AA.`,
            source: reportUrl,
          });
          continue;
        }
        issues.push({
          id: `w3c-bad/${version}-${name}/${r.sc}`,
          wcag: [r.sc],
          selector: '*',
          layer: layerOf(r.sc),
          description: `${r.sc} ${r.name}: ${r.failures.join('; ') || 'fail'}`,
          source: reportUrl,
          ...(BAD_KINDS[r.sc] ? { kind: BAD_KINDS[r.sc] } : {}),
        });
      }
      pages.push({
        page,
        title: titleOf(join(site, page)),
        correctPattern: issues.length === 0,
        issues,
        scope,
        source: reportUrl,
      });
    }
  }
  return {
    source: {
      id: 'w3c-bad',
      name: 'W3C WAI Before and After Demonstration (BAD)',
      url: 'https://www.w3.org/WAI/demos/bad/',
      issueList: 'https://www.w3.org/WAI/demos/bad/before/reports/home.html',
      license: 'W3C Document License and W3C Software License',
      licenseFile: 'LICENSE.md',
      version: 'Pages dated 2012 (retrieved from w3.org)',
      retrieved: '2026-12-05',
      siteDir: 'site',
      method:
        'W3C published a WCAG 2.0 evaluation report for each page. Every A/AA criterion it marks "Fail" is one expected issue on that page (the report names no elements, so any finding with that criterion matches). The "after" pages pass every criterion and measure noise. Findings on criteria the 2.0 report did not evaluate are counted separately.',
    },
    pages,
    excluded,
  };
}

// ---------------------------------------------------------------------------------------------
// W3C ACT Rules: testcases.json lists every example with its expected outcome and requirements.
// ---------------------------------------------------------------------------------------------
export function actScope(testcase) {
  const reqs = testcase.ruleAccessibilityRequirements ?? {};
  return Object.entries(reqs)
    .filter(([key, v]) => /^wcag2\d?:/.test(key) && v && v.forConformance)
    .map(([key]) => key.split(':')[1])
    .filter((sc) => !AAA.has(sc) && !OBSOLETE.has(sc));
}

/** Input aspects that mean a person must read for meaning, listen or watch (#187). */
export const JUDGMENT_ASPECTS = new Set(['Language', 'Audio output', 'Visual output']);

/**
 * The group of an ACT rule from rule-groups.json: "subjective" when its input aspects include one
 * of JUDGMENT_ASPECTS, "objective" otherwise, unless an `override` says why not. Throws when the
 * entry is missing or its group doesn't follow from its aspects without an override.
 */
export function actGroup(ruleId, groups) {
  const g = groups[ruleId];
  if (!g) throw new Error(`act-rules: rule-groups.json has no entry for rule ${ruleId}`);
  if (g.group !== 'objective' && g.group !== 'subjective')
    throw new Error(`act-rules: rule-groups.json ${ruleId} has group "${g.group}"`);
  const derived = (g.inputAspects ?? []).some((a) => JUDGMENT_ASPECTS.has(a))
    ? 'subjective'
    : 'objective';
  if (g.override ? g.group === derived : g.group !== derived)
    throw new Error(
      g.override
        ? `act-rules: rule-groups.json ${ruleId} has an override but its group follows from its input aspects`
        : `act-rules: rule-groups.json ${ruleId} is ${g.group} but its input aspects make it ${derived}; add an override saying why`,
    );
  return g.group;
}

/**
 * The kind (split recall, RECALL_KINDS in packages/core/src/expected.ts) of every failed example of
 * an ACT rule whose primary criterion is split by kind. 73f2c2 "autocomplete attribute has valid
 * value": all ten failed examples are values the HTML autofill grammar rejects (an unknown term, a
 * `work` or `shipping` term in the wrong place or order, a comma, no field name, two field names,
 * an extra token), so they are `invalid`, like the seeded `static/autocomplete-invalid` page.
 */
export const ACT_KINDS = {
  '73f2c2': 'invalid',
  // 4.1.2 Name, Role, Value, by which part assistive technology gets wrong (#189 item 4).
  // Every failed example of a "has non-empty accessible name" rule is a missing name, and the
  // 4b1c6c ones are iframes that share a name but not a purpose: a name that doesn't identify them.
  '2t702h': 'name', // Summary element has non-empty accessible name
  '4b1c6c': 'name', // Iframe elements with identical accessible names have equivalent purpose
  '97a4e1': 'name', // Button has non-empty accessible name
  c487ae: 'name', // Link has non-empty accessible name
  cae760: 'name', // Iframe element has non-empty accessible name
  e086e5: 'name', // Form field has non-empty accessible name
  m6b1q3: 'name', // Menuitem has non-empty accessible name
  // Focusable content that assistive technology doesn't get as a control: inside an element whose
  // children are presentational (its role is dropped), or inside aria-hidden (not exposed at all).
  '307n5z': 'role', // Element with presentational children has no focusable content
  '6cfa84': 'role', // Element with aria-hidden has no content in sequential focus navigation
};

/**
 * The layers a failed ACT example can be relabelled to in scoring.json (`layer` with a
 * `layerReason`), instead of the layer LAYER_BY_SC gives its primary criterion. Only `ai`: an
 * example whose failure shows only in what the media says or shows, not in the markup (#400).
 */
export const ACT_LAYER_OVERRIDES = new Set(['ai']);

export function buildAct(dir = join(EXTERNAL_DIR, 'act-rules')) {
  const site = join(dir, 'site');
  const prefix = 'WAI/content-assets/wcag-act-rules/';
  const { testcases } = readJson(join(dir, 'testcases.json'));
  // Per-example scoring notes, keyed by relativePath, in the same shape as the GDS wcag-map.json:
  // `unlisted` (real barriers the example doesn't list, each checked by a person) and `outOfScope`;
  // on failed examples also `layer` with a `layerReason` (ACT_LAYER_OVERRIDES).
  const notes = existsSync(join(dir, 'scoring.json')) ? readJson(join(dir, 'scoring.json')) : {};
  // Whether each rule's outcome needs human judgment (#187): pages are scored per group as well.
  const groups = readJson(join(dir, 'rule-groups.json')).rules;
  const grouped = new Set();
  const used = new Set();
  const pages = [];
  const excluded = [];
  const excludedRules = new Map();
  let inapplicable = 0;
  const inapplicableRules = new Set();
  for (const t of testcases) {
    let scope = actScope(t);
    const note = notes[t.relativePath];
    if (note) {
      const item = `ACT rule ${t.ruleId} "${t.ruleName}": ${t.testcaseTitle}`;
      if (note.rule !== t.ruleId || note.example !== t.testcaseTitle)
        throw new Error(`act-rules: scoring.json ${t.relativePath} names the wrong example`);
      if (!scope.length || t.expected === 'inapplicable')
        throw new Error(`act-rules: scoring.json ${t.relativePath} is not a scored example`);
      used.add(t.relativePath);
      const source = `${t.rulePage}#${slug(t.testcaseTitle)}`;
      if (note.outOfScope) {
        excluded.push({ item, reason: note.outOfScope, source });
        continue;
      }
      // A failed example whose barrier no deterministic check can tell from its passed twin
      // (#400): it is labelled with the layer that can judge it instead of the table's layer.
      if (note.layer !== undefined) {
        if (t.expected !== 'failed')
          throw new Error(`act-rules: ${item}: a layer goes on failed examples only`);
        if (!ACT_LAYER_OVERRIDES.has(note.layer))
          throw new Error(`act-rules: ${item}: layer "${note.layer}" is not one we relabel to`);
        if (!(note.layerReason?.length > 20))
          throw new Error(`act-rules: ${item}: a layer needs a layerReason`);
      }
      if (note.unlisted) {
        if (t.expected !== 'passed')
          throw new Error(`act-rules: ${item}: unlisted barriers go on passed examples only`);
        for (const u of note.unlisted) {
          for (const sc of u.wcag) layerOf(sc);
          if (!u.selector || !(u.checked?.length > 20))
            throw new Error(
              `act-rules: ${item} unlisted barrier needs a selector and a check note`,
            );
        }
        // Scored like GDS: every criterion of the rule except the unlisted ones. When none is
        // left, the example can't measure noise, so it is listed as excluded instead.
        const unlisted = new Set(note.unlisted.flatMap((u) => u.wcag));
        scope = scope.filter((sc) => !unlisted.has(sc));
        if (!scope.length) {
          excluded.push({
            item,
            reason: `A real barrier the example doesn't list, on the rule's own criteria (${[...unlisted].join(', ')}), so the example can't be scored: ${note.unlisted.map((u) => `${u.selector}: ${u.checked}`).join(' ')}`,
            source,
          });
          continue;
        }
      }
    }
    if (!scope.length) {
      const reqs = Object.keys(t.ruleAccessibilityRequirements ?? {});
      const aaaOnly = reqs.some((k) => /^wcag2\d?:/.test(k) && AAA.has(k.split(':')[1]));
      const e = excludedRules.get(t.ruleId) ?? {
        item: `ACT rule ${t.ruleId} "${t.ruleName}"`,
        reason: aaaOnly
          ? 'Maps only to Level AAA criteria for conformance; Clear A11Y targets A and AA.'
          : 'Maps to no WCAG A/AA criterion for conformance (an atomic part of a composite rule, an ARIA or technique requirement); a failed example does not by itself fail WCAG.',
        source: t.rulePage,
        n: 0,
      };
      e.n++;
      excludedRules.set(t.ruleId, e);
      continue;
    }
    if (t.expected === 'inapplicable') {
      inapplicable++;
      inapplicableRules.add(t.ruleId);
      continue;
    }
    const page = prefix + t.relativePath;
    if (!existsSync(join(site, page))) throw new Error(`act-rules: missing ${page}`);
    const source = `${t.rulePage}#${slug(t.testcaseTitle)}`;
    const ruleName = `${t.ruleName}${t.approved === false ? ' (proposed rule)' : ''}`;
    pages.push({
      page,
      title: `${t.ruleName}: ${t.testcaseTitle}`,
      correctPattern: t.expected === 'passed',
      issues:
        t.expected === 'failed'
          ? [
              {
                id: `act-rules/${t.ruleId}/${slug(t.testcaseTitle)}`,
                wcag: scope,
                selector: '*',
                layer: note?.layer ?? layerOf(scope[0]),
                description: `${ruleName}: ${t.testcaseTitle}`,
                source,
                ...(ACT_KINDS[t.ruleId] ? { kind: ACT_KINDS[t.ruleId] } : {}),
              },
            ]
          : [],
      scope,
      source,
      group: actGroup(t.ruleId, groups),
    });
    grouped.add(t.ruleId);
  }
  // A rule can list two examples with the same title (b4f0c3 has two "Failed Example 2"s), which
  // would give two issues the same id. Those get the start of their test case file name, so every
  // expected id stays unique (fixtures/src/expected-ids.test.ts).
  const idCount = new Map();
  for (const p of pages) for (const i of p.issues) idCount.set(i.id, (idCount.get(i.id) ?? 0) + 1);
  for (const p of pages)
    for (const i of p.issues)
      if (idCount.get(i.id) > 1) i.id += `-${basename(p.page, '.html').slice(0, 7)}`;
  for (const id of Object.keys(groups))
    if (!grouped.has(id)) throw new Error(`act-rules: rule-groups.json ${id} is not a scored rule`);
  for (const key of Object.keys(notes))
    if (!used.has(key)) throw new Error(`act-rules: scoring.json ${key} matches no scored example`);
  excluded.unshift(
    ...[...excludedRules.values()].map(({ n, ...e }) => ({
      ...e,
      item: `${e.item} (${n} examples)`,
    })),
  );
  excluded.push({
    item: `Inapplicable examples of the scored rules (${inapplicable} examples across ${inapplicableRules.size} rules)`,
    reason:
      'An inapplicable example only says the rule does not apply; it makes no pass or fail claim to score against.',
    source: 'https://www.w3.org/WAI/standards-guidelines/act/rules/',
  });
  return {
    source: {
      id: 'act-rules',
      name: 'W3C ACT Rules test cases',
      url: 'https://www.w3.org/WAI/standards-guidelines/act/rules/',
      issueList: 'https://www.w3.org/WAI/content-assets/wcag-act-rules/testcases.json',
      license: 'W3C Software and Document License',
      licenseFile: 'LICENSE.md',
      version: 'w3c/wcag-act-rules@1255390731136befaf5935642af5e53d778739df',
      retrieved: '2026-12-05',
      siteDir: 'site',
      method:
        "testcases.json gives every example its expected outcome and the rule its WCAG requirements. Each failed example of a rule that maps to WCAG A/AA criteria is one expected issue with those criteria; each passed example measures noise. Findings are scored only against the rule's criteria, because the example makes no claim about anything else. A passed example with a real barrier it doesn't list, checked by a person (scoring.json), is not scored on that barrier's criteria.",
    },
    pages: pages.sort((a, b) => a.page.localeCompare(b.page)),
    excluded,
  };
}

// ---------------------------------------------------------------------------------------------
// GOV.UK Design System patterns (#208): the token GOV.UK's guidance gives each field is the
// answer key (answer-key.json); barriers.json lists copies with tokens removed or wrong.
// ---------------------------------------------------------------------------------------------

/** The opening tag of the element with this id: [start, end) offsets. Throws unless exactly one. */
function tagWithId(html, id) {
  const needle = ` id="${id}"`;
  const at = html.indexOf(needle);
  if (at < 0 || html.indexOf(needle, at + 1) >= 0)
    throw new Error(`govuk-patterns: expected one element with id "${id}"`);
  return [html.lastIndexOf('<', at), html.indexOf('>', at) + 1];
}

/** The ids of the page's input, select and textarea elements, read by hand (no regex backtracking). */
function fieldIds(html) {
  const ids = [];
  for (const name of ['<input', '<select', '<textarea']) {
    for (let at = html.indexOf(name); at >= 0; at = html.indexOf(name, at + 1)) {
      const tag = html.slice(at, html.indexOf('>', at) + 1);
      const i = tag.indexOf(' id="');
      if (i >= 0) ids.push(tag.slice(i + 5, tag.indexOf('"', i + 5)));
    }
  }
  return ids;
}

const AUTOCOMPLETE_ATTR = / autocomplete="([^"]*)"/;

/** The autocomplete value of the element with this id, or null when it has none. */
export function autocompleteOf(html, id) {
  const [start, end] = tagWithId(html, id);
  return AUTOCOMPLETE_ATTR.exec(html.slice(start, end))?.[1] ?? null;
}

/**
 * The page with the autocomplete attribute of the element with this id removed (token null) or set
 * to another value. Nothing else changes, so a barrier copy differs from GOV.UK's page only there.
 */
export function setAutocomplete(html, id, token) {
  const [start, end] = tagWithId(html, id);
  const tag = html.slice(start, end);
  if (!AUTOCOMPLETE_ATTR.test(tag))
    throw new Error(`govuk-patterns: #${id} has no autocomplete attribute to change`);
  const next = tag.replace(AUTOCOMPLETE_ATTR, token === null ? '' : ` autocomplete="${token}"`);
  return html.slice(0, start) + next + html.slice(end);
}

/** Every barrier copy as barriers.json describes it, keyed by page path (relative to site/). */
export function govukBarrierPages(dir = join(EXTERNAL_DIR, 'govuk-patterns')) {
  const site = join(dir, 'site');
  const { pages } = readJson(join(dir, 'barriers.json'));
  return Object.fromEntries(
    Object.entries(pages).map(([page, b]) => {
      let html = readFileSync(join(site, b.from), 'utf-8');
      for (const [id, token] of Object.entries(b.set)) html = setAutocomplete(html, id, token);
      return [page, html];
    }),
  );
}

export function buildGovukPatterns(dir = join(EXTERNAL_DIR, 'govuk-patterns')) {
  const site = join(dir, 'site');
  const key = readJson(join(dir, 'answer-key.json')).pages;
  const barriers = readJson(join(dir, 'barriers.json')).pages;
  const rebuilt = govukBarrierPages(dir);
  const pages = [];
  // GOV.UK's guidance speaks only to input purpose, so every page is scored on 1.3.5 alone.
  const scope = ['1.3.5'];
  for (const [page, k] of Object.entries(key)) {
    const html = readFileSync(join(site, page), 'utf-8');
    // The answer key must describe GOV.UK's page exactly: every field, with the token it has.
    const fields = fieldIds(html);
    const keyed = [...k.fields.map((f) => f.id), ...(k.noToken ?? []).map((f) => f.id)];
    if (fields.sort().join() !== [...keyed].sort().join())
      throw new Error(
        `govuk-patterns: ${page} has fields ${fields} but the answer key lists ${keyed}`,
      );
    for (const f of k.fields)
      if (autocompleteOf(html, f.id) !== f.token)
        throw new Error(`govuk-patterns: ${page} #${f.id} is not autocomplete="${f.token}"`);
    for (const f of k.noToken ?? [])
      if (autocompleteOf(html, f.id) !== null)
        throw new Error(`govuk-patterns: ${page} #${f.id} has a token the answer key omits`);
    pages.push({
      page,
      title: titleOf(join(site, page)),
      correctPattern: true,
      issues: [],
      scope,
      source: k.example,
    });
  }
  for (const [page, b] of Object.entries(barriers)) {
    const k = key[b.from];
    if (!k) throw new Error(`govuk-patterns: ${page} copies ${b.from}, which has no answer key`);
    if (readFileSync(join(site, page), 'utf-8') !== rebuilt[page])
      throw new Error(
        `govuk-patterns: ${page} differs from ${b.from} with barriers.json's changes applied`,
      );
    const issues = Object.entries(b.set).map(([id, token]) => {
      const field = k.fields.find((f) => f.id === id);
      if (!field)
        throw new Error(`govuk-patterns: ${page} changes #${id}, which GOV.UK gives no token`);
      if (token === field.token) throw new Error(`govuk-patterns: ${page} #${id} is unchanged`);
      if (token !== null && !b.why)
        throw new Error(`govuk-patterns: ${page} sets a wrong token without saying why`);
      const kind = token === null ? 'missing' : token === 'off' ? 'off' : 'wrong';
      const now = token === null ? 'has no autocomplete attribute' : `has autocomplete="${token}"`;
      return {
        id: `govuk-patterns/${slug(page.replace(/\/index\.html$/, ''))}/${id}`,
        wcag: ['1.3.5'],
        selector: `#${id}`,
        layer: layerOf('1.3.5'),
        description: `${k.pattern}, "${field.label}": GOV.UK's guidance gives autocomplete="${field.token}" ("${k.says}"); this copy ${now}.${token !== null ? ` ${b.why}` : ''}`,
        source: k.guidance,
        kind,
      };
    });
    pages.push({
      page,
      title: titleOf(join(site, page)),
      correctPattern: false,
      issues,
      scope,
      source: k.guidance,
    });
  }
  return {
    source: {
      id: 'govuk-patterns',
      name: 'GOV.UK Design System patterns (input purpose)',
      url: 'https://design-system.service.gov.uk/',
      issueList: 'https://design-system.service.gov.uk/patterns/',
      license: 'MIT (code) and Open Government Licence v3.0 (content)',
      licenseFile: 'LICENSE.md',
      version:
        'design-system.service.gov.uk example pages (GOV.UK Frontend 6.6.0), templates at alphagov/govuk-design-system@eab0d72f61b8372f19483fc48ae626f2645c8b9e',
      retrieved: '2026-12-22',
      siteDir: 'site',
      method:
        "GOV.UK's guidance for its name, address, date of birth, email and phone patterns gives the autocomplete token for each field (answer-key.json). GOV.UK's own example pages are the passing pages; copies with those tokens removed or set to another purpose (barriers.json) are the barrier pages, one expected 1.3.5 issue per changed field. Pages are scored on 1.3.5 only, because the guidance makes no other claim.",
    },
    pages: pages.sort((a, b) => a.page.localeCompare(b.page)),
    excluded: [],
  };
}

// ---------------------------------------------------------------------------------------------
// PACE dataset (#502): a fixed sample of LLM-generated form components, scored on the dataset's
// own per-check schema results (per-check/) with Table B.1's WCAG mappings (wcag-map.json).
// Its numbers are reported apart from the external total (tools/bench, SEPARATE_SOURCES).
// ---------------------------------------------------------------------------------------------

/**
 * Parses CSV text (RFC 4180: quoted fields, doubled quotes, CRLF or LF) into rows of fields, one
 * character at a time, so no regex can backtrack on untrusted input. A leading BOM is dropped.
 */
export function parseCsv(input) {
  const s = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (s[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (quoted) throw new Error('csv: unterminated quoted field');
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** CSV rows as objects keyed by the header row. */
function csvRecords(text) {
  const [header, ...rows] = parseCsv(text);
  if (!header) return [];
  return rows.map((r) => {
    if (r.length !== header.length)
      throw new Error(`csv: a row has ${r.length} fields, the header ${header.length}`);
    return Object.fromEntries(header.map((h, i) => [h, r[i]]));
  });
}

const PACE_DOI = 'https://doi.org/10.5281/zenodo.21303068';
/** The sample rule (SOURCE.md): this system instruction, request variant and repetition. */
export const PACE_SAMPLE = { condition: 'Unguided', variant: 'Unspecified', rep: 1 };
/** The rationale the dataset gives a check it did not apply to the output ("score=2 by rule"). */
const PACE_NOT_APPLICABLE = 'Not applicable; score=2 by rule.';
/** The rationale of every check on an output with no HTML to check: all scores default to 0. */
const PACE_NO_HTML = 'No parseable HTML found; downstream schema checks default to 0.';

/** Every file under `dir`, as paths relative to it with forward slashes. */
function filesUnder(dir, prefix = '') {
  return readdirSync(join(dir, prefix), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? filesUnder(dir, `${prefix}${e.name}/`)
      : e.isFile()
        ? [`${prefix}${e.name}`]
        : [],
  );
}

/**
 * Scope of a PACE output: the criteria of the checks scored 0, and of the checks scored 2 unless a
 * check scored 1 (partial) shares them, because the source doesn't say whether a partial check
 * fails, so a finding on its criteria can't be called a false positive.
 */
export function paceScope(checks) {
  const of = (score) => new Set(checks.filter((c) => c.score === score).flatMap((c) => c.wcag));
  const [zero, partial, met] = [of(0), of(1), of(2)];
  const scope = new Set([...zero, ...[...met].filter((sc) => !partial.has(sc))]);
  return [...scope].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

export function buildPace(dir = join(EXTERNAL_DIR, 'pace')) {
  const site = join(dir, 'site');
  const { checks: map, paper: tableB1 } = readJson(join(dir, 'wcag-map.json'));
  const paper = tableB1.url;
  for (const [id, m] of Object.entries(map)) {
    if (!m.wcag.length && !m.na) throw new Error(`pace: ${id} has no criteria and no N/A note`);
    for (const sc of m.wcag) if (!AAA.has(sc)) layerOf(sc);
  }
  const pageFiles = filesUnder(site).filter((f) => f.endsWith('.html'));
  // model folder -> output file name -> page path (relative to site/)
  const byModel = new Map();
  for (const page of pageFiles) {
    const [model] = page.split('/');
    const names = byModel.get(model) ?? new Map();
    if (names.has(basename(page))) throw new Error(`pace: two sampled outputs named ${page}`);
    names.set(basename(page), page);
    byModel.set(model, names);
  }
  // page path -> its sampled per-check rows
  const rowsOf = new Map();
  const csvDir = join(dir, 'per-check');
  for (const model of readdirSync(csvDir).sort()) {
    for (const file of readdirSync(join(csvDir, model)).filter((f) => f.endsWith('.csv'))) {
      for (const r of csvRecords(readFileSync(join(csvDir, model, file), 'utf-8'))) {
        const where = `pace: per-check/${model}/${file} ${r.component_id} ${r.check_id}`;
        if (
          r.condition_name !== PACE_SAMPLE.condition ||
          r.variant_label !== PACE_SAMPLE.variant ||
          Number(r.rep_idx) !== PACE_SAMPLE.rep
        )
          throw new Error(`${where}: row is outside the sample rule`);
        const page = byModel.get(model)?.get(basename(r.output_file));
        if (!page) throw new Error(`${where}: no sampled output ${r.output_file}`);
        if (!page.includes(`/cond_001/G1/${r.component_id}/rep_01/`))
          throw new Error(`${where}: ${page} is not at the sampled path`);
        // The Claude file names the score column `score`, the other four `check_score`.
        const score = Number(r.score ?? r.check_score);
        if (![0, 1, 2].includes(score)) throw new Error(`${where}: score "${score}"`);
        if (!map[r.check_id]) throw new Error(`${where}: check not in wcag-map.json`);
        rowsOf.set(page, [...(rowsOf.get(page) ?? []), { ...r, score }]);
      }
    }
  }
  for (const page of pageFiles)
    if (!rowsOf.has(page)) throw new Error(`pace: ${page} has no per-check rows`);

  const pages = [];
  const excluded = [];
  const tally = new Map();
  const count = (item, reason, source) => {
    const e = tally.get(item) ?? { item, reason, source, n: 0 };
    e.n++;
    tally.set(item, e);
  };
  for (const page of [...pageFiles].sort()) {
    const rows = rowsOf.get(page);
    const first = rows[0];
    const model = page.split('/')[0];
    const label = `${model} ${first.component_id} ${first.component_title}`;
    if (rows.some((r) => r.rationale === PACE_NO_HTML)) {
      excluded.push({
        item: `${page} (${label})`,
        reason: `The output has no HTML the checks could parse, so the dataset sets every check to 0 by default ("${PACE_NO_HTML}") instead of judging it.`,
        source: PACE_DOI,
      });
      continue;
    }
    const checks = [];
    for (const r of rows) {
      const m = map[r.check_id];
      if (r.rationale === PACE_NOT_APPLICABLE) {
        count(
          `${r.check_id}, not applicable`,
          `The dataset gives the check 2 with the rationale "${PACE_NOT_APPLICABLE}": it did not apply the check to the output, so the 2 is not a pass and makes no claim either way.`,
          PACE_DOI,
        );
        continue;
      }
      if (!m.wcag.length) {
        count(
          `${r.check_id}, every score`,
          `Table B.1 maps the check to no WCAG criterion (N/A: "${m.na}").`,
          paper,
        );
        continue;
      }
      if (m.wcag.every((sc) => AAA.has(sc))) {
        count(
          `${r.check_id}, every score`,
          `Maps only to Level AAA criteria; Clear A11Y targets A and AA.`,
          paper,
        );
        continue;
      }
      const wcag = m.wcag.filter((sc) => !AAA.has(sc));
      if (r.score === 1)
        excluded.push({
          item: `${page} (${label}): ${r.check_id} scored 1 ("${r.rationale}")`,
          reason: "Partial satisfaction; the source doesn't say whether it fails.",
          source: PACE_DOI,
        });
      checks.push({ ...r, wcag, kind: m.kind });
    }
    const scope = paceScope(checks);
    if (!scope.length) {
      excluded.push({
        item: `${page} (${label})`,
        reason: 'No check scored 0 or 2 on a WCAG criterion, so the output has nothing to score.',
        source: PACE_DOI,
      });
      continue;
    }
    const issues = checks
      .filter((c) => c.score === 0)
      .map((c) => ({
        id: `pace/${slug(`${model} ${c.component_id}`)}/${slug(c.check_id)}`,
        wcag: c.wcag,
        selector: '*',
        layer: layerOf(c.wcag[0]),
        description: `${c.component_title} (${c.model_name}, ${c.component_id}): ${c.check_id} scored 0: ${c.rationale}`,
        source: PACE_DOI,
        ...(c.kind ? { kind: c.kind } : {}),
      }));
    pages.push({
      page,
      title: `${first.model_name}: ${first.component_title} (${first.component_id}, ${PACE_SAMPLE.condition}, ${PACE_SAMPLE.variant}, repetition ${PACE_SAMPLE.rep})`,
      correctPattern: issues.length === 0,
      issues,
      scope,
      source: PACE_DOI,
    });
  }
  excluded.unshift(
    ...[...tally.values()].map(({ n, ...e }) => ({ ...e, item: `${e.item} (${n} outputs)` })),
  );
  return {
    source: {
      id: 'pace',
      name: 'PACE dataset sample (AI-generated form components, schema checks)',
      url: PACE_DOI,
      issueList: PACE_DOI,
      license: 'CC BY 4.0',
      licenseFile: 'LICENSE.md',
      version:
        'Zenodo record 21303068, v1 (11 July 2026), PACE dataset.zip md5 fbba2117d4172862408be175b5fdf5e0',
      retrieved: '2027-01-02',
      siteDir: 'site',
      method:
        "A fixed sample (SOURCE.md): every component from every model under the Unguided system instruction and the Unspecified request, repetition 1. Each schema check the dataset's per-check file scores 0 on an output is one expected issue with the criteria Table B.1 maps it to; checks scored 2 are passes, checks scored 1, not applicable, or mapped to no WCAG criterion are excluded. Each output is scored only on its checks' criteria. These are automated labels, so a score measures agreement with PACE's schema checks, not recall against a human audit.",
    },
    pages,
    excluded,
  };
}

export const EXTERNAL_BUILDERS = {
  alphagov: buildAlphagov,
  'w3c-bad': buildBad,
  'act-rules': buildAct,
  'govuk-patterns': buildGovukPatterns,
  pace: buildPace,
};

/** Every external suite, keyed by source id, as the JSON text it should have on disk. */
export function buildExternalExpected() {
  return Object.fromEntries(
    Object.entries(EXTERNAL_BUILDERS).map(([id, build]) => [
      id,
      JSON.stringify(build(), null, 2) + '\n',
    ]),
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  mkdirSync(EXTERNAL_EXPECTED_DIR, { recursive: true });
  for (const [id, json] of Object.entries(buildExternalExpected())) {
    const file = join(EXTERNAL_EXPECTED_DIR, `${id}.json`);
    writeFileSync(file, json);
    const suite = JSON.parse(json);
    const issues = suite.pages.reduce((n, p) => n + p.issues.length, 0);
    const ok = suite.pages.filter((p) => p.correctPattern).length;
    console.log(
      `${relative(FIXTURES, file)}: ${suite.pages.length} pages (${ok} passing), ${issues} issues, ${suite.excluded.length} excluded items`,
    );
  }
}
