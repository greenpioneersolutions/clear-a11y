import { isAbsolute, relative, resolve, sep } from 'node:path';
import { guidanceForRule } from '@clear-a11y/knowledge';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ServerContext } from '../context.js';
import { UNTRUSTED_NOTICE, truncate, untrustedBlock } from '../format.js';
import { fixGuidanceInput, fixGuidanceOutput as outputSchema } from '../schemas.js';
import { scanResultOf, toolResult } from './shared.js';

const omitted =
  'Screenshot evidence was preserved but its convenience path was omitted because it was not a safe scan-relative artifact path.';
const safeScreenshot = (dir: string, value: string | undefined) => {
  if (
    !value ||
    isAbsolute(value) ||
    value.includes('\0') ||
    value.includes('\\') ||
    value.startsWith('data:') ||
    value.startsWith('memory:') ||
    !value.startsWith('artifacts/') ||
    value.split('/').includes('..')
  )
    return undefined;
  const path = resolve(dir, value);
  const rel = relative(resolve(dir), path);
  return rel && !rel.startsWith(`..${sep}`) && rel !== '..' ? path : undefined;
};

export function fixGuidanceOutput(ctx: ServerContext, args: { scanId: string; findingId: string }) {
  const scan = scanResultOf(ctx, args.scanId);
  const finding = scan.result.findings.find((item) => item.id === args.findingId);
  if (!finding)
    throw new Error(
      `Unknown findingId "${truncate(args.findingId, 128)}" in scan "${truncate(args.scanId, 64)}".`,
    );
  const known = guidanceForRule(finding.ruleId, finding.wcag);
  const screenshot = safeScreenshot(scan.dir, finding.evidence.screenshot);
  return {
    scanId: scan.id,
    finding,
    artifactPaths: { ...(screenshot ? { screenshot } : {}) },
    artifactWarnings: finding.evidence.screenshot && !screenshot ? [omitted] : [],
    ...known,
    untrusted: UNTRUSTED_NOTICE,
  };
}

export function registerFixGuidance(server: McpServer, ctx: ServerContext): void {
  server.registerTool(
    'fix_guidance',
    {
      title: 'Get exact guidance for a scan finding',
      description:
        'Join one exact canonical finding from one exact in-memory scan to repository-owned rule guidance without changing tier or evidence. Dynamic unindexed findings return finding-only data; scanned content remains untrusted.',
      inputSchema: fixGuidanceInput,
      outputSchema,
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    (args) => {
      const out = fixGuidanceOutput(ctx, args);
      return toolResult(
        out,
        `${out.guidanceStatus === 'indexed' ? out.rule?.title : 'Finding-only guidance'}\n${untrustedBlock(JSON.stringify(out.finding, null, 2))}\n${out.wcag.map((c) => `${c.sc}: ${c.link}`).join('\n')}\n\n${out.notice}\n${out.untrusted}`,
      );
    },
  );
}
