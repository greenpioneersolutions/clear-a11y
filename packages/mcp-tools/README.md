# @clear-a11y/mcp-tools

The [Model Context Protocol](https://modelcontextprotocol.io) tools of [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y): `scan_url`, `scan_repo`, `scan_app` (native Android and iOS apps through a local Appium server; local servers only), `keyboard_walk`, `get_findings`, `get_report`, `retest`, and the knowledge tools (`fix_guidance`, `fix_context`, `explain_rule`, `lookup_wcag`, `aria_pattern`, `check_widget`, `list_rules`), the `clear-a11y://skill` and `clear-a11y://scans/{scanId}` resources, and the bundled [`SKILL.md`](SKILL.md).

Most people want one of the servers built on it instead:

- [`@clear-a11y/mcp`](https://github.com/greenpioneersolutions/clear-a11y/tree/main/apps/mcp): the stdio server your coding agent starts on your machine, built from this repository (`pnpm nx run mcp:build`, then `node apps/mcp/dist/main.js`).
- The self-hosted [Clear A11Y server](https://github.com/greenpioneersolutions/clear-a11y/tree/main/apps/server), which serves the same tools over Streamable HTTP at `/mcp`.

## Install

```sh
npm install @clear-a11y/mcp-tools @modelcontextprotocol/sdk
npx playwright install chromium   # the browser the scans drive
```

## Usage

```ts
import { createServer } from '@clear-a11y/mcp-tools';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

const mcp = createServer({ outDir: '.clear-a11y/mcp' });
await mcp.server.connect(new StdioServerTransport());
// on shutdown
await mcp.close();
```

`createServer` builds an `McpServer` with the tools and resources. The scan store and the headless browser live in a context (`createContext`), so several server instances can share one, as a stateless HTTP endpoint does.

## Documentation

- MCP guide: https://greenpioneersolutions.github.io/clear-a11y/guides/mcp/
- Source: https://github.com/greenpioneersolutions/clear-a11y/tree/main/packages/mcp-tools
