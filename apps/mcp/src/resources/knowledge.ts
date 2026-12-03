import {
  getKnowledgeIndex,
  getRule,
  getWcag,
  listRules,
  NON_CONFORMANCE_NOTICE,
} from '@clear-a11y/knowledge';
import { ResourceTemplate, type McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

const json = (uri: URL, value: unknown) => ({
  contents: [
    {
      uri: uri.href,
      mimeType: 'application/json' as const,
      text: `${JSON.stringify(value, null, 2)}\n`,
    },
  ],
});

export function decodeRuleResourceId(raw: string): string {
  if (!raw || raw.length > 384 || raw.includes('/') || raw.includes('\0'))
    throw new Error('Invalid rule resource identifier.');
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    throw new Error('Invalid rule resource encoding.');
  }
  if (
    decoded.length > 128 ||
    decoded.includes('%') ||
    decoded.includes('\0') ||
    decoded === '.' ||
    decoded === '..' ||
    decoded.split('/').some((part) => part === '.' || part === '..') ||
    !/^[a-z0-9-]+(?:\/[a-z0-9-]+)+$/.test(decoded)
  )
    throw new Error('Invalid rule resource identifier.');
  return decoded;
}

export function ruleResourcePayload(raw: string) {
  const id = decodeRuleResourceId(raw);
  const rule = getRule(id);
  if (!rule) throw new Error(`Unknown ruleId "${id.slice(0, 128)}".`);
  return { rule, notice: NON_CONFORMANCE_NOTICE };
}

export function wcagResourcePayload(sc: string) {
  if (!/^\d\.\d{1,2}\.\d{1,2}$/.test(sc))
    throw new Error(`Unknown WCAG success criterion "${sc.slice(0, 32)}".`);
  const criterion = getWcag(sc);
  if (!criterion) throw new Error(`Unknown WCAG success criterion "${sc.slice(0, 32)}".`);
  return {
    status: criterion.removed ? ('removed' as const) : ('current' as const),
    criterion,
    rules: listRules({}).rules.filter((rule) => rule.wcag.some((reference) => reference.sc === sc)),
    resourceUri: `clear-a11y://wcag/${sc}`,
    notice: NON_CONFORMANCE_NOTICE,
  };
}

export function registerKnowledgeResources(server: McpServer): void {
  server.registerResource(
    'rule-knowledge',
    new ResourceTemplate('clear-a11y://rules/{id}', {
      list: () => ({
        resources: getKnowledgeIndex().rules.map((rule) => ({
          uri: rule.resourceUri,
          name: rule.id,
          title: rule.title,
          mimeType: 'application/json',
        })),
      }),
    }),
    {
      title: 'Clear A11Y rule knowledge',
      description:
        'Exact repository-owned rule guidance, WCAG links, fixtures, and seeded-fixture coverage.',
      mimeType: 'application/json',
    },
    (uri) => {
      const raw = uri.pathname.replace(/^\//, '');
      return json(uri, ruleResourcePayload(raw));
    },
  );
  server.registerResource(
    'wcag-knowledge',
    new ResourceTemplate('clear-a11y://wcag/{sc}', {
      list: () => ({
        resources: getKnowledgeIndex().wcag.map((criterion) => ({
          uri: `clear-a11y://wcag/${criterion.sc}`,
          name: criterion.sc,
          title: criterion.title,
          mimeType: 'application/json',
        })),
      }),
    }),
    {
      title: 'WCAG success criterion knowledge',
      description:
        'Core WCAG metadata, authoritative link, fixture coverage, linked rules, and explicit removed status.',
      mimeType: 'application/json',
    },
    (uri, variables) => json(uri, wcagResourcePayload(String(variables['sc'] ?? ''))),
  );
}
