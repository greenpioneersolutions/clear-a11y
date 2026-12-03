import {
  getRule,
  getWcag,
  listRules,
  NON_CONFORMANCE_NOTICE,
  type FixtureCoverage,
  type WcagReference,
} from '@clear-a11y/knowledge';
import type { Command } from 'commander';

interface ExplainIo {
  out(text: string): void;
}
const coverage = (value: FixtureCoverage) =>
  value.status === 'measured'
    ? `Seeded fixture coverage: ${value.matched}/${value.expected} (recall ${value.recall}).`
    : 'Seeded fixture coverage: not-measured.';
const criterion = (item: WcagReference) =>
  `${item.sc} ${item.title} (Level ${item.level}, WCAG ${item.version})\n${item.link}\n${coverage(item.fixtureCoverage)}`;

export function renderExplanation(target: string): string {
  if (!target || target.length > 128)
    throw new Error(
      'Invalid explanation target: expected an exact rule ID or WCAG success criterion up to 128 characters.',
    );
  const wcag = getWcag(target);
  if (wcag) {
    const rules = listRules({}).rules.filter((rule) =>
      rule.wcag.some((reference) => reference.sc === target),
    );
    return [
      `${criterion(wcag)}\nStatus: ${wcag.removed ? 'removed' : 'current'}`,
      '',
      'Matching rules:',
      ...rules.map((rule) => `- ${rule.id} [${rule.tier}]`),
      `Resource: clear-a11y://wcag/${target}`,
      '',
      NON_CONFORMANCE_NOTICE,
      '',
    ].join('\n');
  }
  if (/^\d+\.\d+\.\d+$/.test(target))
    throw new Error(`Unknown WCAG success criterion "${target.slice(0, 128)}".`);
  const rule = getRule(target);
  if (!rule) throw new Error(`Unknown ruleId "${target.slice(0, 128)}".`);
  const code = rule.fix.code.flatMap((block) => [
    `\`\`\`${block.language ?? ''}`,
    block.value.replace(/\n$/, ''),
    '```',
  ]);
  return [
    rule.title,
    `Rule: ${rule.id}`,
    `Tier: ${rule.tier}`,
    `Engine: ${rule.engine}`,
    '',
    ...rule.wcag.flatMap((item) => [criterion(item), '']),
    `Fix summary: ${rule.fix.summary}`,
    rule.fix.text,
    ...code,
    '',
    'Barrier fixtures:',
    ...rule.fixtures.barrier.map((f) => `- ${f.path} (${f.url})`),
    'Correct-pattern fixtures:',
    ...rule.fixtures.correctPattern.map((f) => `- ${f.path} (${f.url})`),
    `Documentation: ${rule.documentation.url}`,
    `Resource: ${rule.resourceUri}`,
    '',
    NON_CONFORMANCE_NOTICE,
    '',
  ].join('\n');
}

export function registerExplainCommand(program: Command, io: ExplainIo): void {
  program
    .command('explain')
    .description(
      'Explain one registered Clear A11Y rule or exact WCAG success criterion from the local deterministic knowledge index.',
    )
    .argument('<ruleId|SC>', 'registered rule ID or exact WCAG success criterion')
    .action((target: string) => io.out(renderExplanation(target)));
}
