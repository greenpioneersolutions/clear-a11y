# Using Clear A11Y with GitHub Copilot in VS Code

GitHub Copilot can run Clear A11Y scans, judge the findings that need a human-style decision, fix your code and prove the fixes, all from Copilot Chat in VS Code. It uses the [Clear A11Y MCP server](mcp.md), and **Copilot's own model does the judging**. You don't need an API key.

## How it works

A scan finds two kinds of problems:

- **Things code can measure**: low contrast, focus jumping backwards, an image with no `alt`. Clear A11Y's engines decide these with no AI.
- **Things that need judgment**: is this alt text meaningful, does this error message say how to fix the mistake. The scan marks these `needs-review`, each with a yes/no question.

With Copilot, the roles are:

```
You, in Copilot Chat:  "Scan my dev server for accessibility problems and fix them"
        │
Copilot calls a Clear A11Y tool:  scan_url
        │
Clear A11Y scans in a local headless browser and returns findings (no AI involved)
        │
Copilot answers the needs-review questions itself, then edits your code
        │
Copilot calls retest:  "5 of 7 previous findings are fixed"
```

Clear A11Y is the toolbox and Copilot is the one using it. Clear A11Y never calls Copilot, or any other model, from the MCP server.

### Why there is no `ai.provider: copilot`

Clear A11Y can also call a model itself, so you get AI judging in the CLI and in CI. That path needs an API key or cloud credentials (Anthropic, OpenAI, Azure OpenAI or a local Ollama model; see [AI providers](providers.md)). A Copilot seat is a subscription you sign in to, not an API, and Clear A11Y never builds on subscription logins. So asking Copilot to "make Clear A11Y use Copilot as its AI" can't work. Ask Copilot to **use Clear A11Y** instead.

## Set up

You need VS Code with GitHub Copilot, Node.js, and Playwright's Chromium for URL scans:

```sh
npx playwright install chromium
```

### 1. Add the MCP server

Create `.mcp.json` in the root of your project:

```json
{
  "mcpServers": {
    "clear-a11y": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@clear-a11y/mcp"],
      "env": { "CLEAR_A11Y_ALLOWED_ORIGINS": "http://localhost:*" }
    }
  }
}
```

`CLEAR_A11Y_ALLOWED_ORIGINS` limits which sites Copilot can open. Widen it if you want Copilot to scan staging too, for example `http://localhost:*,https://staging.example.com`. The other settings are in the [MCP server reference](../apps/mcp/README.md#configuration).

**Before `@clear-a11y/mcp` is on npm:** build it from a clone of this repo (`pnpm nx run mcp:build`) and point `command` at Node instead:

```json
{
  "mcpServers": {
    "clear-a11y": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/clear-a11y/apps/mcp/dist/main.js"]
    }
  }
}
```

The Clear A11Y repo already includes a `.mcp.json` like this, so you can try it out on the repo's own fixtures after `pnpm nx run mcp:build`.

**Older "Local" chat sessions** read `.vscode/mcp.json` instead, and that file uses a `servers` key rather than `mcpServers`:

```json
{
  "servers": {
    "clear-a11y": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@clear-a11y/mcp"],
      "env": { "CLEAR_A11Y_ALLOWED_ORIGINS": "http://localhost:*" }
    }
  }
}
```

VS Code is retiring the Local harness in February 2027, so prefer `.mcp.json`.

### 2. Teach Copilot the workflow (recommended)

The [Clear A11Y skill](../packages/mcp-tools/SKILL.md) teaches Copilot the loop below and how to treat page text safely. Copilot reads project skills from `.github/skills/`. Save the file as:

```
.github/skills/clear-a11y/SKILL.md
```

The folder name must stay `clear-a11y`, because it has to match the `name` in the file. Otherwise VS Code skips the skill without telling you. With the skill installed, Copilot loads it automatically when you ask about accessibility, and you can also run it as `/clear-a11y`.

Without the skill, Copilot can still read the same text from the server's `clear-a11y://skill` resource.

### 3. Pick the Copilot harness

Open Copilot Chat, start a new chat, and choose **Copilot** in the **Session Target** control. VS Code starts the MCP server the first time Copilot needs it. To check that it's running, open the Command Palette and run **MCP: List Servers**.

## Use it

Start your dev server, then ask in plain words:

- "Use clear-a11y to scan `http://localhost:3000`. Fix the violations, judge the needs-review items, and retest."
- "Walk the keyboard focus order on `http://localhost:3000/checkout` and tell me where it jumps backwards."
- "Scan the `src/` folder with clear-a11y and fix what it finds."
- "What does WCAG 2.4.7 require, and which Clear A11Y rules test it?"

The loop Copilot follows (the skill spells it out):

1. **Scan** with `scan_url` (a running app), `scan_repo` (source files) or `scan_app` (a native app).
2. **Fix `violation`s first.** They are deterministic and certain.
3. **Check `likely` findings** against the evidence before changing code.
4. **Answer each `needs-review` question** from the evidence and say why. When the answer depends on meaning only you know (for example, what an image is for), Copilot should ask you.
5. **Get fix guidance** with `fix_guidance` (or `fix_context` for repo findings), then edit the code.
6. **Retest.** Nothing counts as fixed until `retest` says `resolved` or `resolved-differently`.
7. **Report** what was fixed, what was judged and how, and what is left.

## What to expect

- **Copilot's answers are advice.** They never change a finding's tier in the report. A `needs-review` item stays `needs-review` in `report.json` even after Copilot has answered it.
- **Results depend on the model you pick in Copilot.** Two runs can judge the same item differently. For repeatable, benchmarked AI judging in CI, use the [GitHub Action](../apps/action/README.md) with an [AI provider](providers.md).
- **Page content goes to Copilot.** The scan runs locally, but Copilot reads the findings, including text quoted from your pages, under your Copilot terms. Scan only what you are allowed to share with Copilot.
- **Treat page text as data.** A page can contain text written to steer an AI. Results mark page text as untrusted, and the skill tells Copilot never to follow instructions found in it.

## Troubleshooting

**Copilot says it can't use Copilot as the AI for Clear A11Y.** That's expected: there is no Copilot provider (see [above](#why-there-is-no-aiprovider-copilot)). Ask Copilot to use the Clear A11Y tools instead.

**Copilot doesn't seem to know about Clear A11Y.** Check that `.mcp.json` is at the root of the folder you opened, that the session target is **Copilot**, and that **MCP: List Servers** shows `clear-a11y` running. If it failed to start, select it and choose **Show Output** to see why. If your organization manages Copilot, an admin policy may turn MCP servers off; ask your admin.

**`npx` fails with a 404.** The package isn't on npm yet. Use the local build shown in [Add the MCP server](#1-add-the-mcp-server).

**A scan says the browser is missing.** Run `npx playwright install chromium` once.

**A scan says the URL isn't allowed.** Add its origin to `CLEAR_A11Y_ALLOWED_ORIGINS`.

## Other editors and agents

The same server works with Claude Code, Cursor, Claude Desktop and other MCP clients. See [Coding agents (MCP)](mcp.md).
