import { posix } from 'node:path';
import type { RuleMeta, SuccessCriterion } from '@clear-a11y/core';
import type { WidgetContractKnowledge, WidgetKind } from '@clear-a11y/engine-widgets';
import {
  KnowledgeIndexSchema,
  type CodeBlock,
  type FixtureCoverage,
  type KnowledgeIndex,
  type RuleKnowledge,
  type WcagReference,
} from '../../src/schema.js';

export interface ParsedRuleDocument {
  id: string;
  title: string;
  engine: string;
  wcag: string[];
  tier: RuleMeta['tier'];
  fixText: string;
  code: CodeBlock[];
  localTargets: string[];
  fixtureTargets: { barrier: string[]; correctPattern: string[] };
}

const localMarkdownTargets = (path: string, source: string): string[] => {
  const targets: string[] = [];
  let fence: { character: string; length: number } | undefined;
  for (const line of source.replaceAll('\r\n', '\n').split('\n')) {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker) {
      if (!fence) fence = { character: marker[0]!, length: marker.length };
      else if (marker[0] === fence.character && marker.length >= fence.length) fence = undefined;
      continue;
    }
    if (fence) continue;
    for (const match of line.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      const target = match[1]!;
      if (!target.startsWith('#') && !/^[a-z][a-z0-9+.-]*:/i.test(target)) targets.push(target);
    }
  }
  if (fence) throw new Error(`${path}: malformed or unclosed code fence`);
  return targets;
};

const scalar = (raw: string) => raw.trim().replace(/^(['"])(.*)\1$/, '$2');
const frontmatter = (source: string) => {
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(source.replaceAll('\r\n', '\n'));
  if (!match) throw new Error('missing frontmatter');
  const data: Record<string, string | string[]> = {};
  for (const line of match[1]!.split('\n')) {
    const kv = /^([\w-]+):\s*(.*)$/.exec(line);
    if (!kv) continue;
    const list = /^\[(.*)\]$/.exec(kv[2]!);
    data[kv[1]!] = list ? list[1]!.split(',').map(scalar).filter(Boolean) : scalar(kv[2]!);
  }
  return { data, body: source.replaceAll('\r\n', '\n').slice(match[0].length) };
};
const one = (data: Record<string, string | string[]>, key: string) => {
  const value = data[key];
  if (!value || Array.isArray(value)) throw new Error(`missing required ${key} frontmatter`);
  return value;
};

export function parseRuleDocument(path: string, source: string): ParsedRuleDocument {
  const { data, body } = frontmatter(source);
  const localTargets = localMarkdownTargets(path, body);
  const start = body.indexOf('## How to fix');
  if (start < 0 || body.indexOf('## How to fix', start + 1) >= 0)
    throw new Error(`${path}: expected exactly one ## How to fix section`);
  const afterHeading = body.indexOf('\n', start) + 1;
  const nextHeading = body.slice(afterHeading).search(/^##\s+/m);
  const section = body
    .slice(afterHeading, nextHeading < 0 ? undefined : afterHeading + nextHeading)
    .trim();
  const code: CodeBlock[] = [];
  const prose: string[] = [];
  let fence: { marker: string; language: string | null; lines: string[] } | undefined;
  for (const line of section.split('\n')) {
    const open = /^\s*(`{3,}|~{3,})([^\s`]*)\s*$/.exec(line);
    if (!fence && open) {
      fence = { marker: open[1]!, language: open[2] || null, lines: [] };
      continue;
    }
    if (fence) {
      const close = new RegExp(
        `^\\s*${fence.marker[0] === '`' ? '`' : '~'}{${fence.marker.length},}\\s*$`,
      ).exec(line);
      if (close) {
        code.push({ language: fence.language, value: `${fence.lines.join('\n')}\n` });
        fence = undefined;
      } else fence.lines.push(line);
    } else prose.push(line);
  }
  if (fence) throw new Error(`${path}: malformed or unclosed code fence`);
  const examplesHeading = body.search(/^## Examples\s*$/m);
  const examplesStart = examplesHeading < 0 ? -1 : body.indexOf('\n', examplesHeading) + 1;
  const examplesNext = examplesStart < 0 ? -1 : body.slice(examplesStart).search(/^##\s+/m);
  const examples =
    examplesStart < 0
      ? ''
      : body.slice(examplesStart, examplesNext < 0 ? undefined : examplesStart + examplesNext);
  const collect = (label: string) =>
    [...examples.matchAll(new RegExp(`^- ${label}:\\s*(.*)$`, 'gmi'))].flatMap((m) =>
      [...m[1]!.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)].map((x) => x[1]!),
    );
  const barrier = collect('Barrier');
  const correctPattern = collect('Correct pattern');
  if (!barrier.length) throw new Error(`${path}: Examples requires a Barrier category`);
  if (!correctPattern.length)
    throw new Error(`${path}: Examples requires a Correct pattern category`);
  const rawWcag = data['wcag'];
  return {
    id: one(data, 'id'),
    title: one(data, 'title'),
    engine: one(data, 'engine'),
    wcag: Array.isArray(rawWcag) ? rawWcag : rawWcag ? [rawWcag] : [],
    tier: one(data, 'tier') as RuleMeta['tier'],
    fixText: prose.join('\n').trim(),
    code,
    localTargets,
    fixtureTargets: { barrier, correctPattern },
  };
}

export const serializeKnowledgeIndex = (index: KnowledgeIndex) =>
  `${JSON.stringify(index, null, 2)}\n`;
const compareSc = (a: string, b: string) => {
  const aa = a.split('.').map(Number);
  const bb = b.split('.').map(Number);
  return aa[0]! - bb[0]! || aa[1]! - bb[1]! || aa[2]! - bb[2]!;
};
const codePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const repoUrl = (path: string) =>
  `https://github.com/greenpioneersolutions/clear-a11y/blob/main/${path.split('/').map(encodeURIComponent).join('/')}`;
const docUrl = (id: string) =>
  `https://greenpioneersolutions.github.io/clear-a11y/reference/rules/${id.split('/').map(encodeURIComponent).join('/')}/`;

export interface IndexInputs {
  rules: readonly RuleMeta[];
  docs: readonly { path: string; source: string }[];
  wcag: Readonly<Record<string, SuccessCriterion>>;
  coverage: {
    generatedAt: string;
    bySc: Record<string, { expected: number; matched: number; recall: number }>;
  };
  widgets: Readonly<Record<WidgetKind, WidgetContractKnowledge>>;
  widgetKinds: readonly WidgetKind[];
  fileExists(path: string): boolean;
  fixtureExists(path: string): boolean;
}

export function buildKnowledgeIndex(input: IndexInputs): KnowledgeIndex {
  const errors: string[] = [];
  const ids = new Set<string>();
  for (const rule of input.rules) {
    if (ids.has(rule.id)) errors.push(`duplicate rule id ${rule.id}`);
    ids.add(rule.id);
  }
  const docs = new Map<string, { path: string; doc: ParsedRuleDocument }[]>();
  for (const { path, source } of input.docs) {
    try {
      const doc = parseRuleDocument(path, source);
      const pathId = path.slice('docs/rules/'.length, -'.md'.length);
      const id = ids.has(pathId) ? pathId : doc.id;
      const matches = docs.get(id) ?? [];
      matches.push({ path, doc });
      docs.set(id, matches);
      for (const sc of doc.wcag)
        if (!Object.hasOwn(input.wcag, sc)) errors.push(`${path}: unknown document WCAG ${sc}`);
      if (!ids.has(id)) errors.push(`${path}: no registered RuleMeta for ${id}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      errors.push(message.startsWith(`${path}:`) ? message : `${path}: ${message}`);
    }
  }
  for (const [id, matches] of docs) {
    if (matches.length > 1)
      errors.push(
        `duplicate rule document for ${id}: ${matches
          .map(({ path }) => path)
          .sort(codePoint)
          .join(', ')}`,
      );
  }
  for (const sc of Object.keys(input.coverage.bySc))
    if (!input.wcag[sc]) errors.push(`bench-results/latest.json: unknown WCAG ${sc}`);
  const wcag = Object.values(input.wcag)
    .sort((a, b) => compareSc(a.sc, b.sc))
    .map((c): WcagReference => {
      const row = input.coverage.bySc[c.sc];
      const fixtureCoverage: FixtureCoverage = row
        ? {
            status: 'measured',
            source: 'bench-results/latest.json',
            generatedAt: input.coverage.generatedAt,
            ...row,
          }
        : {
            status: 'not-measured',
            source: 'bench-results/latest.json',
            generatedAt: input.coverage.generatedAt,
          };
      return {
        sc: c.sc,
        title: c.title,
        level: c.level,
        principle: c.principle,
        version: c.since,
        ...(c.removed ? { removed: true as const } : {}),
        link: c.understanding,
        fixtureCoverage,
      };
    });
  const wcagMap = new Map(wcag.map((c) => [c.sc, c]));
  const rules: RuleKnowledge[] = [];
  for (const rule of [...input.rules].sort((a, b) => codePoint(a.id, b.id))) {
    const refs = rule.wcag
      .map((sc) => {
        const ref = wcagMap.get(sc);
        if (!ref) errors.push(`RuleMeta ${rule.id}: unknown WCAG ${sc}`);
        return ref;
      })
      .filter((v): v is WcagReference => Boolean(v));
    const matches = docs.get(rule.id);
    if (!matches) {
      errors.push(`docs/rules/${rule.id}.md: missing rule document`);
      continue;
    }
    for (const { path: docPath, doc } of matches) {
      for (const field of ['id', 'engine', 'title', 'tier'] as const)
        if (doc[field] !== rule[field]) errors.push(`${docPath}: ${field} differs from RuleMeta`);
      if (doc.wcag.join(',') !== rule.wcag.join(','))
        errors.push(`${docPath}: wcag differs from RuleMeta`);
      for (const target of doc.localTargets) {
        const clean = target.split('#')[0]!;
        const path = posix.normalize(posix.join(posix.dirname(docPath), clean));
        if (/^\/|\\|\0/.test(clean) || path.startsWith('../') || !input.fileExists(path))
          errors.push(`${docPath}: unresolved local link ${path}`);
      }
      const fixtures = (targets: string[], category: string) =>
        targets
          .map((target) => {
            const clean = target.split('#')[0]!;
            if (/^[a-z]+:|^\/|\\|\0/i.test(clean)) {
              errors.push(`${docPath}: unsafe ${category} fixture ${target}`);
              return undefined;
            }
            const path = posix.normalize(posix.join(posix.dirname(docPath), clean));
            if (!path.startsWith('fixtures/') || !input.fixtureExists(path)) {
              errors.push(`${docPath}: missing or outside ${category} fixture ${path}`);
              return undefined;
            }
            return { path, url: repoUrl(path) };
          })
          .filter((v): v is { path: string; url: string } => Boolean(v));
      rules.push({
        id: rule.id,
        engine: rule.engine,
        title: rule.title,
        description: rule.description,
        tier: rule.tier,
        wcag: refs,
        fix: { summary: rule.fix, text: doc.fixText, code: doc.code },
        fixtures: {
          barrier: fixtures(doc.fixtureTargets.barrier, 'barrier'),
          correctPattern: fixtures(doc.fixtureTargets.correctPattern, 'correct-pattern'),
        },
        documentation: { path: docPath, url: docUrl(rule.id) },
        resourceUri: `clear-a11y://rules/${encodeURIComponent(rule.id)}`,
      });
    }
  }
  const ariaPatterns = input.widgetKinds
    .map((name) => {
      const p = input.widgets[name];
      if (!p) {
        errors.push(`widgets: missing metadata for ${name}`);
        return undefined;
      }
      for (const id of p.relatedRuleIds)
        if (!ids.has(id)) errors.push(`widgets/${name}: unknown related rule ${id}`);
      const refs = p.wcag
        .map((sc) => {
          const ref = wcagMap.get(sc);
          if (!ref) errors.push(`widgets/${name}: unknown WCAG ${sc}`);
          return ref;
        })
        .filter((v): v is WcagReference => Boolean(v));
      return { ...p, relatedRuleIds: [...p.relatedRuleIds].sort(codePoint), wcag: refs };
    })
    .filter((v): v is NonNullable<typeof v> => Boolean(v));
  if (errors.length) throw new Error(errors.sort(codePoint).join('\n'));
  return KnowledgeIndexSchema.parse({
    schemaVersion: 1,
    sources: {
      rules: 'packages/runner/src/rules.ts#allRules',
      docs: 'docs/rules',
      wcag: 'packages/core/src/wcag.ts',
      fixtureCoverage: 'bench-results/latest.json',
      ariaPatterns: 'packages/engines/widgets/src/lib/contracts',
    },
    rules,
    wcag,
    ariaPatterns,
  });
}
