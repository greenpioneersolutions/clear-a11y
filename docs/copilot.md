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

Clear A11Y runs from a clone of its repository on your machine. Nothing is downloaded from a package registry, and the scans run in a local headless browser.

You need VS Code with GitHub Copilot, Node.js and [pnpm](https://pnpm.io) (through Corepack).

### 1. Build the server from the repo

```sh
git clone https://github.com/greenpioneersolutions/clear-a11y.git
cd clear-a11y
pnpm install
pnpm exec playwright install chromium   # the browser URL scans use
pnpm nx run mcp:build                   # writes apps/mcp/dist/main.js
```

Run `pnpm nx run mcp:build` again after you pull new changes.

### 2. Register the server with Copilot

**Working inside the Clear A11Y repo:** there is nothing to add. The repo's own `.mcp.json` already registers the server you just built.

**Scanning your own project:** create `.mcp.json` in the root of that project and point it at your clone with an absolute path:

```json
{
  "mcpServers": {
    "clear-a11y": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/clear-a11y/apps/mcp/dist/main.js"],
      "env": { "CLEAR_A11Y_ALLOWED_ORIGINS": "http://localhost:*" }
    }
  }
}
```

**Every project at once:** put the same `mcpServers` entry in your Copilot user configuration, `~/.copilot/mcp-config.json` (or `$COPILOT_HOME/mcp-config.json` if you set `COPILOT_HOME`).

`CLEAR_A11Y_ALLOWED_ORIGINS` limits which sites Copilot can open. Widen it if you want Copilot to scan staging too, for example `http://localhost:*,https://staging.example.com`. The other settings are in the [MCP server reference](../apps/mcp/README.md#configuration).

**Older "Local" chat sessions** read `.vscode/mcp.json` instead, and that file uses a `servers` key rather than `mcpServers`:

```json
{
  "servers": {
    "clear-a11y": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/clear-a11y/apps/mcp/dist/main.js"],
      "env": { "CLEAR_A11Y_ALLOWED_ORIGINS": "http://localhost:*" }
    }
  }
}
```

VS Code is retiring the Local harness in February 2027, so prefer `.mcp.json`.

### 3. Teach Copilot the workflow (recommended)

The [Clear A11Y skill](../packages/mcp-tools/SKILL.md) teaches Copilot the loop below and how to treat page text safely. Copy it from your clone into the project you are working on:

```sh
mkdir -p .github/skills/clear-a11y
cp /absolute/path/to/clear-a11y/packages/mcp-tools/SKILL.md .github/skills/clear-a11y/SKILL.md
```

To use it in every project, copy it to `~/.copilot/skills/clear-a11y/SKILL.md` instead.

The folder name must stay `clear-a11y`, because it has to match the `name` in the file. Otherwise VS Code skips the skill without telling you. With the skill installed, Copilot loads it automatically when you ask about accessibility, and you can also run it as `/clear-a11y`.

Without the skill, Copilot can still read the same text from the server's `clear-a11y://skill` resource.

### 4. Pick the Copilot harness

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

**Copilot doesn't seem to know about Clear A11Y.** Check that `.mcp.json` is at the root of the folder you opened, that the session target is **Copilot**, and that **MCP: List Servers** shows `clear-a11y` running. If it failed to start, select it and choose **Show Output** to see why. If `clear-a11y` isn't listed at all, VS Code didn't pick up the project file: put the same `mcpServers` entry, with the **absolute** path to `apps/mcp/dist/main.js`, in your Copilot user configuration `~/.copilot/mcp-config.json` and start a new chat. That works in every folder you open. If your organization manages Copilot, an admin policy may turn MCP servers off; ask your admin.

**The server fails with "Cannot find module ... dist/main.js".** The server isn't built, or the path is wrong. Run `pnpm nx run mcp:build` in your clone, and check that the path in `.mcp.json` is absolute and ends in `apps/mcp/dist/main.js`.

**A scan says the browser is missing.** Run `pnpm exec playwright install chromium` once in your clone.

**A scan says the URL isn't allowed.** Add its origin to `CLEAR_A11Y_ALLOWED_ORIGINS`.

## Other editors and agents

The same server works with Claude Code, Cursor, Claude Desktop and other MCP clients. See [Coding agents (MCP)](mcp.md).
