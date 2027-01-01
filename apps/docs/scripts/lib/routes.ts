import { href } from './page.ts';

/**
 * Markdown files elsewhere in the repo that the site publishes as pages. They stay the source of
 * truth (engine and app slices edit them next to their code); the site imports them on every build.
 */
export interface ImportedDoc {
  /** Repo-relative source path. */
  source: string;
  slug: string;
  /** Title override; otherwise the file's first `# heading`. */
  title?: string;
  description?: string;
  /** Page shown when the source file doesn't exist yet. */
  placeholder?: { title: string; body: string };
}

export const IMPORTED_DOCS: readonly ImportedDoc[] = [
  {
    source: 'docs/repo-scanning.md',
    slug: 'guides/repo-scanning',
    description:
      'Scan a source repo: lint, Storybook stories and an opt-in dev server, with findings mapped to files and lines.',
  },
  {
    source: 'docs/flows.md',
    slug: 'guides/flows',
    title: 'Recorded flows (sign-in, checkout)',
    description:
      'Replay a sign-in, basket or checkout journey and scan the page at each step, with passwords kept out of the flow file and the report.',
  },
  {
    source: 'docs/mcp.md',
    slug: 'guides/mcp',
    title: 'Coding agents (MCP)',
    description:
      'Use Clear A11Y from Claude Code, Cursor and other MCP clients, with your own agent as the judge.',
  },
  {
    source: 'docs/copilot.md',
    slug: 'guides/copilot',
    title: 'GitHub Copilot (VS Code)',
    description:
      'Use Clear A11Y from Copilot Chat in VS Code: Copilot runs the scans and judges the findings, with no API key.',
  },
  {
    source: 'packages/mcp-tools/SKILL.md',
    slug: 'guides/mcp-skill',
    title: 'The agent skill (SKILL.md)',
    description: 'The skill that teaches a coding agent the scan, judge, fix and verify loop.',
  },
  {
    source: 'apps/mcp/README.md',
    slug: 'guides/mcp-server',
    title: 'MCP server reference',
    description: 'Install, tools, inputs and outputs of the Clear A11Y MCP server.',
  },
  {
    source: 'apps/action/README.md',
    slug: 'guides/github-action',
    title: 'GitHub Action',
    description:
      'Scan what a pull request changed and report to code scanning, a job summary and an HTML report.',
  },
  {
    source: 'docs/playwright.md',
    slug: 'guides/playwright',
    title: 'Playwright tests',
    description:
      'Scan every page and state your Playwright tests reach, with their login: a fixture, a matcher and a merged report.',
  },
  {
    source: 'docs/extension.md',
    slug: 'guides/extension',
    title: 'Chrome extension',
    description:
      'Audit the tab you are looking at, signed in and in any state: Solo mode in the page, Local mode with every engine through a local bridge.',
  },
  {
    source: 'docs/pdf.md',
    slug: 'guides/pdf',
    title: 'PDF checks',
    description:
      'Check PDFs linked from your pages or kept in your repo with veraPDF: install, options, rules and limits.',
  },
  {
    source: 'docs/ocr.md',
    slug: 'guides/ocr',
    title: 'OCR checks',
    description:
      'Read the words in images offline with tesseract.js and find images whose alt text leaves them out: install, rules and limits.',
  },
  {
    source: 'docs/native.md',
    slug: 'guides/native',
    title: 'Native apps',
    description:
      'Scan iOS and Android apps with Appium: requirements, quick start, rules, React Native source mapping, recording, tests and limits.',
  },
  {
    source: 'docs/desktop.md',
    slug: 'guides/desktop',
    title: 'Desktop app',
    description: 'The Clear A11Y desktop app.',
    placeholder: {
      title: 'Desktop app (coming soon)',
      body: 'A desktop app for scanning sites without the command line is being built. Until it ships, use the [CLI](/getting-started/), the [GitHub Action](/guides/github-action/) or your [coding agent](/guides/mcp/). This page will describe installing it, scanning and reviewing findings once it is released.',
    },
  },
  {
    source: 'docs/audit-import.md',
    slug: 'guides/audit-import',
    title: 'Score against your own audit',
    description:
      'Measure how much of your own sanitized human audit Clear A11Y finds, privately on your machine.',
  },
  {
    source: 'docs/benchmark-external.md',
    slug: 'concepts/benchmark-external',
    title: 'External baseline and gap report',
    description:
      'How Clear A11Y scores on accessibility test pages written by others (GDS, W3C BAD, W3C ACT Rules), and what it misses.',
  },
  {
    source: 'docs/self-hosting.md',
    slug: 'guides/self-hosting',
    title: 'Self-hosting',
    description: 'Run the Clear A11Y API server and workers on your own machine or in a container.',
  },
  {
    source: 'docs/containers.md',
    slug: 'guides/containers',
    title: 'Running in a container (Docker or Podman)',
    description:
      'Build and run the Clear A11Y CLI and server images with Docker or Podman, and where the two differ.',
  },
  {
    source: 'apps/server/README.md',
    slug: 'guides/server-api',
    title: 'Server API reference',
    description: 'Endpoints and settings of the self-hosted Clear A11Y server.',
  },
  {
    source: 'docs/providers.md',
    slug: 'guides/providers',
    description:
      'Bring your own model: Anthropic, OpenAI, Azure OpenAI or a local model through Ollama. Off by default.',
  },
  {
    source: 'docs/reports.md',
    slug: 'guides/reports',
    title: 'Reports (JSON, SARIF, HTML)',
    description: 'What each report format contains and how the HTML report helps you decide.',
  },
  {
    source: 'docs/retest.md',
    slug: 'guides/retest',
    title: 'Retest',
    description:
      'Check every fix against the last report: resolved, resolved differently, still open, changed, removed or not verifiable. No AI, no database.',
  },
  {
    source: 'docs/coverage-map.md',
    slug: 'guides/coverage-map',
    title: 'Coverage map',
    description:
      'See which pages of a site your saved scans have checked and which are left, across the CLI, extension, MCP server and Playwright tests.',
  },
  {
    source: 'docs/review.md',
    slug: 'guides/review',
    title: 'Guided review',
    description:
      'Confirm or reject findings on the live page with one keystroke, log missed issues and export an audit report.',
  },
  {
    source: 'docs/tickets.md',
    slug: 'guides/tickets',
    title: 'Ticket export',
    description:
      'File findings in Jira, Azure DevOps, GitHub Issues or a CSV file with evidence and fix guidance, without duplicates, and close the ones a retest proves fixed.',
  },
  {
    source: 'docs/fixes.md',
    slug: 'guides/fixes',
    title: 'Fix pull requests',
    description:
      'Draft fixes for repo findings with your own model, keep only the ones a retest proves, and open them as draft pull requests.',
  },
  {
    source: 'docs/personas.md',
    slug: 'guides/personas',
    description:
      'Keyboard-only, screen-reader and voice-control persona agents that try to complete your tasks.',
  },
  {
    source: 'docs/github-action.md',
    slug: 'architecture/github-action',
    title: 'How the GitHub Action works',
    description: 'Internals of apps/action: changed files to targets to reports.',
  },
  {
    source: 'docs/adr/README.md',
    slug: 'architecture/adr',
    title: 'Architecture decisions',
    description: 'Architecture decision records (ADRs).',
  },
  {
    source: 'docs/adr/0001-architecture.md',
    slug: 'architecture/adr/0001-architecture',
    description: 'ADR 0001: the architecture of Clear A11Y.',
  },
  {
    source: 'docs/adr/0002-nx-workspace.md',
    slug: 'architecture/adr/0002-nx-workspace',
    description: 'ADR 0002: the Nx workspace setup.',
  },
  {
    source: 'docs/adr/0003-engine-pass-records.md',
    slug: 'architecture/adr/0003-engine-pass-records',
    description: 'ADR 0003: engines report verified passes that settle needs-review findings.',
  },
  {
    source: 'docs/adr/0004-run-analytics.md',
    slug: 'architecture/adr/0004-run-analytics',
    description:
      'ADR 0004: opt-in run analytics, sent only to a server you run, with counts and finding ids but no page content.',
  },
  {
    source: 'docs/adr/0005-overlapping-rules.md',
    slug: 'architecture/adr/0005-overlapping-rules',
    description:
      'ADR 0005: when rules in several engines catch the same barrier, the report shows one finding.',
  },
  {
    source: 'docs/adr/0006-run-diff.md',
    slug: 'architecture/adr/0006-run-diff',
    description: 'ADR 0006: comparing two runs by finding id (new, fixed, recurring).',
  },
  {
    source: 'docs/adr/0007-watch-mode.md',
    slug: 'architecture/adr/0007-watch-mode',
    description: 'ADR 0007: watch mode re-scans the localhost routes a source change affects.',
  },
  {
    source: 'docs/adr/0008-finding-linked-knowledge.md',
    slug: 'architecture/adr/0008-finding-linked-knowledge',
    description:
      'ADR 0008: rule explanations, WCAG lookup and fix guidance tied to findings, from our own rule docs.',
  },
  {
    source: 'docs/adr/0009-voice-control-engine.md',
    slug: 'architecture/adr/0009-voice-control-engine',
    description: 'ADR 0009: a voice control engine and a voice-control persona.',
  },
  {
    source: 'docs/adr/0010-scheduled-scans.md',
    slug: 'architecture/adr/0010-scheduled-scans',
    description:
      'ADR 0010: scheduled scans on the server, with sitemap discovery, run diffs and webhooks.',
  },
  {
    source: 'docs/adr/0011-remote-mcp.md',
    slug: 'architecture/adr/0011-remote-mcp',
    description:
      'ADR 0011: the server serves the MCP tools at /mcp over Streamable HTTP, with a remote-safe tool set.',
  },
  {
    source: 'docs/adr/0012-browser-egress-guard.md',
    slug: 'architecture/adr/0012-browser-egress-guard',
    description:
      'ADR 0012: server scans run behind an egress proxy that checks every browser request, including redirects.',
  },
  {
    source: 'docs/adr/0013-virtual-screen-reader.md',
    slug: 'architecture/adr/0013-virtual-screen-reader',
    description:
      'ADR 0013: an offline virtual screen reader in engine-at for reading order, headings, landmarks and announcements.',
  },
  {
    source: 'docs/adr/0014-apg-slider-radio-tree.md',
    slug: 'architecture/adr/0014-apg-slider-radio-tree',
    description:
      'ADR 0014: ARIA Authoring Practices keyboard contracts for sliders, radio groups and tree views.',
  },
  {
    source: 'docs/adr/0015-real-screen-reader-confirmation.md',
    slug: 'architecture/adr/0015-real-screen-reader-confirmation',
    description:
      'ADR 0015: a real screen reader (VoiceOver, NVDA) only confirms existing findings.',
  },
  {
    source: 'docs/adr/0016-retest-status-model.md',
    slug: 'architecture/adr/0016-retest-status-model',
    description: 'ADR 0016: retest a previous report; six statuses, relocation and fix checks.',
  },
  {
    source: 'docs/adr/0017-ai-set-judges.md',
    slug: 'architecture/adr/0017-ai-set-judges',
    description:
      'ADR 0017: AI set judges review several elements together; "checked: sufficient" records.',
  },
  {
    source: 'docs/adr/0018-engine-observations.md',
    slug: 'architecture/adr/0018-engine-observations',
    description: 'ADR 0018: engines share observations (announcements) through the runner.',
  },
  {
    source: 'docs/adr/0019-human-verdict-layer.md',
    slug: 'architecture/adr/0019-human-verdict-layer',
    description: 'ADR 0019: human verdicts are kept apart from findings and never change a tier.',
  },
  {
    source: 'docs/adr/0020-ai-recommendations.md',
    slug: 'architecture/adr/0020-ai-recommendations',
    description: 'ADR 0020: AI recommendations are opt-in, always marked and never change a tier.',
  },
  {
    source: 'docs/adr/0021-playwright-fixture.md',
    slug: 'architecture/adr/0021-playwright-fixture',
    description:
      'ADR 0021: scanning inside Playwright tests; read-only engines in place, interactive ones on a new tab.',
  },
  {
    source: 'docs/adr/0022-ticket-export.md',
    slug: 'architecture/adr/0022-ticket-export',
    description: 'ADR 0022: ticket export to Jira, Azure DevOps and GitHub Issues.',
  },
  {
    source: 'docs/adr/0023-pdf-checks-verapdf.md',
    slug: 'architecture/adr/0023-pdf-checks-verapdf',
    description:
      'ADR 0023: PDF checks with veraPDF; opt-in, findings on the PDF, WCAG mapping only where sound.',
  },
  {
    source: 'docs/adr/0024-external-benchmark.md',
    slug: 'architecture/adr/0024-external-benchmark',
    description:
      'ADR 0024: scoring against test pages and issue lists we did not write, offline, without tuning.',
  },
  {
    source: 'docs/adr/0025-fix-pull-requests.md',
    slug: 'architecture/adr/0025-fix-pull-requests',
    description: 'ADR 0025: fix pull requests, drafted by your model and verified by retest.',
  },
  {
    source: 'docs/adr/0026-run-analytics-v2.md',
    slug: 'architecture/adr/0026-run-analytics-v2',
    description:
      'ADR 0026: run analytics v2 with source, coverage scope, salted page hashes and a finding lifecycle.',
  },
  {
    source: 'docs/adr/0027-chrome-extension.md',
    slug: 'architecture/adr/0027-chrome-extension',
    description:
      'ADR 0027: the Chrome extension and the local bridge; Solo and Local modes, and the security model.',
  },
  {
    source: 'docs/adr/0028-native-app-scanning.md',
    slug: 'architecture/adr/0028-native-app-scanning',
    description:
      'ADR 0028: native app scanning with Appium, captures and pure checks; the Finding schema is unchanged.',
  },
  {
    source: 'docs/adr/0029-container-runtimes.md',
    slug: 'architecture/adr/0029-container-runtimes',
    description:
      'ADR 0029: Docker and Podman are both supported; one Dockerfile per image, documented and tested for both.',
  },
  {
    source: 'docs/adr/0030-cli-providers.md',
    slug: 'architecture/adr/0030-cli-providers',
    description:
      'ADR 0030: AI judges can run through a Copilot, Claude Code or Codex CLI you are already logged into, with every call locked down.',
  },
  {
    source: 'docs/adr/0033-website-demo-target.md',
    slug: 'architecture/adr/0033-website-demo-target',
    description:
      "ADR 0033: the website's marketing pages carry disclosed, planted accessibility problems, checked by exact match; everything else stays at zero findings.",
  },
  {
    source: 'CONTRIBUTING.md',
    slug: 'contributing',
    title: 'Contributing',
    description:
      'Set up the repo, the contribution flow, commit sign-off and how to add rules and fixtures.',
  },
  {
    source: 'docs/release.md',
    slug: 'contributing/release-process',
    description:
      'How Clear A11Y versions and publishes packages and the GitHub Action with nx release and npm provenance, from CI only.',
  },
  { source: 'docs/ROADMAP.md', slug: 'roadmap', description: 'Where Clear A11Y is going.' },
];

export interface LinkContext {
  /** Repo-relative path -> site slug, for every published Markdown file. */
  routes: ReadonlyMap<string, string>;
  /** Base URL for linking to files on GitHub, e.g. "https://github.com/greenpioneersolutions/clear-a11y". */
  repoUrl: string;
  /** Git ref for GitHub links. */
  ref: string;
  /** Does this repo-relative path exist (file or directory)? */
  exists: (repoPath: string) => boolean;
}

/**
 * Resolves a relative link from a published Markdown file: to a site page when the target is
 * published, otherwise to the file on GitHub. Records a problem when the target doesn't exist.
 */
export function makeLinkResolver(ctx: LinkContext, problems: string[], from: string) {
  return (repoPath: string, hash: string): string => {
    const clean = repoPath.replace(/\/$/, '');
    const slug =
      ctx.routes.get(clean) ??
      ctx.routes.get(`${clean}/README.md`) ??
      ctx.routes.get(`${clean}/index.md`);
    if (slug !== undefined) return href(slug, hash);
    if (clean.startsWith('..') || clean === '.' || !ctx.exists(clean)) {
      problems.push(`${from}: link target ${repoPath}${hash} does not exist in the repository.`);
      return `${ctx.repoUrl}/blob/${ctx.ref}/${clean}${hash}`;
    }
    return `${ctx.repoUrl}/blob/${ctx.ref}/${clean}${hash}`;
  };
}
