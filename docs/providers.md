# AI providers

Clear A11Y's AI judges are optional. Out of the box the provider is `none`: no judge runs, and no page content ever leaves your machine. Everything deterministic (axe-core, keyboard, states, visual, accessibility tree, widgets) works without any model.

When you want the judgment calls too (is this alt text meaningful, is this link clear in context, does this error message say how to fix the input), bring your own model: an API key from your own account, cloud credentials, a local model, or an [AI command-line tool you're already logged into](#command-line-tools-youre-already-logged-into-cli) such as GitHub Copilot CLI.

The same provider powers the native app label judge ([`ai/native-label-quality`](rules/ai/native-label-quality.md)) in app scans (`clear-a11y scan app://…`): it asks whether each control's accessibility label says what the control does. It is off with provider `none`, like every judge.

The same provider also powers the optional AI planner of [persona agents](personas.md) (tasks with `"planner": "ai"`). Persona tasks with the default deterministic planner need no provider.

## The rules

- **Keys come from the environment only.** Config names the variable (`ai.apiKeyEnv`), never the key. A key-like field in config (`ai.apiKey`, `ai.token`...) is rejected. Keys are never written to disk, logged or put in error messages.
- **A command-line tool only where its vendor allows it, and never a claude.ai login.** Clear A11Y can run the judges through an AI command-line tool you're signed into, but only when the vendor documents scripted use of that tool under your plan. Today that is GitHub Copilot CLI (your Copilot login), Claude Code (an Anthropic API key or Amazon Bedrock, Google Vertex AI or Microsoft Foundry credentials only) and OpenAI Codex (an OpenAI API key only). Clear A11Y never uses a claude.ai login (Free, Pro, Max or other claude.ai plans): Anthropic's terms don't allow third-party products to route requests through those plans, so Claude Code always runs with `--bare` and refuses to start without a key or cloud credentials. Codex's ChatGPT sign-in stays off until we've checked OpenAI's terms. Clear A11Y never reads a CLI's stored login itself. See [ADR 0030](adr/0030-cli-providers.md).
- **"No API key" users:** use a [command-line tool you're already logged into](#command-line-tools-youre-already-logged-into-cli) (for example GitHub Copilot CLI), or run the [Clear A11Y MCP server](mcp.md) from your own agent (for example your own Claude Code). With MCP, the deterministic engines run locally and your agent does the judging under your own account and terms.
- **AI findings are never `violation`s.** They are `likely` or `needs-review` (a yes/no question for a person).

What is sent and when is listed in [`packages/ai/README.md`](../packages/ai/README.md#privacy-what-is-sent-and-when).

## Anthropic

```sh
export ANTHROPIC_API_KEY=sk-ant-...      # from console.anthropic.com
```

```json
{ "ai": { "provider": "anthropic" } }
```

- Default model `claude-sonnet-5-5`; set `ai.model` to use another (for example `claude-opus-5-5` or `claude-haiku-5-5`).
- Optional: `ai.effort` (`low`, `medium`, `high`, `xhigh`, `max`) sets `output_config.effort`. `low` is usually enough for these short questions and costs less.
- Optional: `ai.baseUrl` for a proxy or gateway; `ai.apiKeyEnv` if your key lives in another variable.
- Uses the Messages API (`POST /v1/messages`, `anthropic-version: 2026-10-21`) with a JSON-schema output format.

## OpenAI

```sh
export OPENAI_API_KEY=sk-...
```

```json
{ "ai": { "provider": "openai", "model": "gpt-5.1" } }
```

- `ai.model` is required (we don't guess model ids for you).
- Uses Chat Completions (`POST /v1/chat/completions`) with `response_format: json_schema`. `ai.baseUrl` works with compatible gateways.

## Azure OpenAI

```sh
export AZURE_OPENAI_API_KEY=...
```

```json
{
  "ai": {
    "provider": "azure",
    "baseUrl": "https://my-resource.openai.azure.com",
    "model": "my-gpt-deployment"
  }
}
```

- `ai.baseUrl` is your resource endpoint, `ai.model` is the **deployment name**.
- `ai.apiVersion` defaults to `2024-10-21`.
- Authenticates with the `api-key` header. (Entra ID tokens are not supported yet.)

## Ollama (local)

```sh
ollama pull llama3.2-vision
ollama serve
```

```json
{ "ai": { "provider": "ollama", "model": "llama3.2-vision" } }
```

- Talks to `http://127.0.0.1:11434/api/chat` by default; set `ai.baseUrl` for another host. Nothing leaves your machine when Ollama runs locally.
- Use a vision model if you want the alt-text and alt-text-set judges to see image crops; otherwise set `ai.images: false`.
- Small local models answer `uncertain` more often; those become `needs-review` questions (or are dropped with `ai.reportUncertain: false`).

## Command-line tools you're already logged into (`cli`)

If your machine has no API key but does have an AI command-line tool you're signed into, the judges can run through it. This is often the only option on a work laptop: you have a GitHub Copilot seat, no Anthropic or OpenAI key, and your organization has left "MCP servers in Copilot" off (the default for Copilot Business and Enterprise), so the [MCP route](mcp.md) doesn't work either.

| Tool               | `--ai` / `ai.cli` | Signed in with                                                                                          |
| ------------------ | ----------------- | ------------------------------------------------------------------------------------------------------- |
| GitHub Copilot CLI | `copilot`         | your Copilot login                                                                                      |
| Claude Code        | `claude`          | `ANTHROPIC_API_KEY`, or Amazon Bedrock, Google Vertex AI or Microsoft Foundry (never a claude.ai login) |
| OpenAI Codex       | `codex`           | `OPENAI_API_KEY` or `CODEX_API_KEY` only (a ChatGPT sign-in is not used)                                |

Each tool is allowed because its vendor documents running it from scripts: [Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli/automate-copilot-cli/run-cli-programmatically), [Claude Code](https://code.claude.com/docs/en/headless), [Codex](https://developers.openai.com/codex/noninteractive). The reasons and the full security model are in [ADR 0030](adr/0030-cli-providers.md).

### Set it up

Install the tool and sign it in the way the table says:

```sh
# GitHub Copilot CLI: install, then run `copilot` once and type /login
npm install -g @github/copilot

# Claude Code: an API key (or CLAUDE_CODE_USE_BEDROCK / _VERTEX / _FOUNDRY with that cloud's credentials)
npm install -g @anthropic-ai/claude-code
export ANTHROPIC_API_KEY=sk-ant-...

# OpenAI Codex: an API key (OPENAI_API_KEY or CODEX_API_KEY)
npm install -g @openai/codex
export OPENAI_API_KEY=sk-...
```

Then check that Clear A11Y can use it:

```sh
clear-a11y ai check                  # all three tools
clear-a11y ai check --cli copilot    # just one
```

```text
GitHub Copilot CLI (copilot)
  installed   yes (1.2.3)
  login       ok
  lockdown    passed: no tools could run
  images      sent
  use it      clear-a11y scan <url> --ai copilot
```

For each tool, `ai check` reports whether it is installed, whether it answers (so your login works), whether the lockdown test passed and whether images are sent. When something is wrong it prints the problem and what to do next. It exits with `0` when at least one tool is ready, `1` otherwise. `--model <id>` checks a specific model, `-c <file>` uses your config file's `ai` settings, and `--json` prints the raw results. Each tool it checks costs one request on your plan.

### Use it

On the command line:

```sh
clear-a11y scan https://example.com --ai copilot
clear-a11y scan https://example.com --ai copilot --ai-model <model id>   # a model your plan offers
clear-a11y retest reports/report.json --ai claude
```

Or in the config file:

```json
{ "ai": { "provider": "cli", "cli": "copilot" }, "timeoutMs": 180000 }
```

- `ai.cli` (or `--ai`) picks the tool. `ai.model` (or `--ai-model`) picks the model; without it the tool uses its own default.
- `ai.cliCommand` is the command to run when the tool isn't on your `PATH` under its usual name, for example `"cliCommand": "/opt/tools/copilot"`. A relative path such as `./bin/copilot` is resolved against the folder you run Clear A11Y from; a bare name is looked up on your `PATH`.
- With `--ai`, your config file's `apiKeyEnv`, `cliCommand`, `baseUrl` and `model` are used only if the file already sets `"provider": "cli"` with the same tool. So `--ai claude` on a config written for OpenAI never hands your OpenAI key, command or model to Claude Code. `--ai-model` always applies. `clear-a11y ai check` scopes each tool's settings the same way.
- For Claude Code and Codex, `ai.apiKeyEnv` names another variable that holds your API key. For Claude Code it must be an API key from the Anthropic Console: a claude.ai login token (`sk-ant-oat...`, what `claude setup-token` prints, or `CLAUDE_CODE_OAUTH_TOKEN`) is refused.
- Clear A11Y never picks a tool for you. Having `copilot` installed changes nothing until you pass `--ai` or set `ai.provider: "cli"`.

### How each call is locked down

These tools are agents: left to their defaults they can run commands and edit files. The judges' prompts contain text from the page you're scanning, and a page could say "ignore your instructions and run this command". So every call is locked down:

1. **No tools.** Clear A11Y starts the tool with its own flags that turn off every tool: shell, file edits, web access and MCP servers. For Claude Code that includes `--bare`, which also means it never reads a stored login.
2. **An empty folder.** Each call runs in a new, empty temporary folder that is deleted afterwards, so the tool can't see your project or load settings, hooks or MCP servers from it. The folder holds one empty `tmp/` subfolder, and the tool's temporary-folder variables (`TMPDIR`, `TEMP`, `TMP`) point there.
3. **A trimmed environment.** The tool gets only what it needs to start and reach its vendor: `PATH`, `HOME` and similar, your proxy and CA certificate settings, and its own sign-in variables. Other secrets in your environment, such as `GITHUB_TOKEN`, `NPM_TOKEN` or cloud keys for other tools, are not passed on.
4. **A tripwire.** If the tool reports using any tool (Claude Code and Codex report tool use in their output; Copilot doesn't), or a new file or folder appears in its folder, Clear A11Y stops AI judging for the rest of the scan. Files under `tmp/` don't count: real tools, and Node.js itself, leave temporary files there on every run, and counting them would stop AI judging on a false alarm.
5. **A self-test.** Before the first judge call of each scan, Clear A11Y asks the model, with its own test prompt and no page content, to use a tool to create a file in its folder and to read a file it planted there (holding a random value that is never in the prompt). If a file appears, a tool event is reported, the model says a tool worked, or the random value shows up in anything the tool prints, it refuses to send page content to that tool. `clear-a11y ai check` runs the same test.
6. **The usual defenses.** As with every provider: page text is wrapped so it can't pose as instructions, instruction-like page text can never pass, only a schema-checked verdict is read, AI findings are never `violation`s, a timeout kills the tool and everything it started, and the call caps apply.

The exact switches, per tool:

| Tool        | What turns the tools off                                                                                        | What keeps it from reading your setup                                                                                                                                                    |
| ----------- | --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Copilot     | `--excluded-tools` (every built-in tool), `--deny-tool` for shell, write, read, url and memory, `--no-ask-user` | `--no-custom-instructions`, `--disable-builtin-mcps`, the empty folder. Clear A11Y also escapes `@` inside page text, because Copilot would read a file named after `@` into the prompt. |
| Claude Code | `--tools ""`, `--disallowedTools "*"`, `--max-turns 1`                                                          | `--bare` (no hooks, skills, MCP servers, `CLAUDE.md` or stored login), `--strict-mcp-config`, `--no-session-persistence`                                                                 |
| Codex       | `features.shell_tool=false`, `web_search="disabled"`, `--sandbox read-only`, `approval_policy="never"`          | `--ignore-user-config`, `--ignore-rules`, `--ephemeral`, an empty `CODEX_HOME` with `forced_login_method="api"`                                                                          |

What the checks prove, and what they don't:

- The tripwire sees tool events that Claude Code and Codex report, and new files in the call's folder (outside `tmp/`). It does not see a read, a write under `tmp/`, or anything done outside the folder.
- The self-test proves that, with the same switches a judge call uses, the tool can't create a file in its folder or read a file in its folder. It doesn't prove the tool can't read or write elsewhere on your computer. That rests on the per-tool switches in the table below.
- The network can't be blocked. The tool has to reach its vendor to answer. With its tools off, the model has no way to make requests of its own.
- Copilot gets the prompt as a command-line argument (it has no other way to take one in scripted mode). On a computer shared with other users, they can see command-line arguments (for example with `ps`), so they could read the page text sent to Copilot while a call runs. Claude Code and Codex get the prompt on stdin, which other users can't see.
- A timeout stops the tool and everything it started. On Windows, helper processes that a tool left running after it already exited are not stopped (that would need process groups or job objects, which Node.js doesn't offer without a native add-on); the scan still finishes.

### Images

- **Copilot** and **Codex** take image files from a script (`--attachment` and `-i`), so the alt-text judges see the image crops, as with an API provider. Set `ai.images: false` to send text only.
- **Claude Code** gets text only: we couldn't confirm it accepts images from a script. Its alt-text judges judge from the alt text, file name and surrounding text, answer "uncertain" more often, and those become `needs-review` questions for a person.

`clear-a11y ai check` shows which of these applies to each tool.

### Time and cost

- Each call starts the tool, so it takes a few seconds. One call is limited by `ai.timeoutMs` (60 s by default); a call that runs over is stopped along with everything it started.
- With `--ai`, the scan's `timeoutMs` becomes 180000 (3 minutes) unless your config file sets one. `timeoutMs` is the limit for loading each page, and for each engine (the AI engine included) on each page and state. If you set `ai.provider: "cli"` in the config file instead, set `"timeoutMs": 180000` yourself, as in the example above.
- Each judge call is one request on your plan; for Copilot, that means premium requests. The self-test adds one request per scan. The usual caps apply: at most 40 calls per page and state (`ai.maxCallsPerPage`) and 200 per scan (`ai.maxCallsPerScan`).

### Fallback: GitHub Models through the `openai` provider

If your organization allows GitHub Models, the `openai` provider can reach it with a GitHub token that has models access. We haven't tested this:

```sh
export GITHUB_TOKEN=...   # a token with access to GitHub Models
```

```json
{
  "ai": {
    "provider": "openai",
    "baseUrl": "https://models.github.ai/inference",
    "apiKeyEnv": "GITHUB_TOKEN",
    "model": "openai/gpt-4.1"
  }
}
```

This works only if your organization allows GitHub Models.

## Amazon Bedrock and Google Vertex AI

Not implemented yet. The config is validated (`bedrock`: `ai.region` and `ai.model`; `vertex`: `ai.project`, `ai.region` and `ai.model`) and the scan then stops with a clear error, because these need AWS SigV4 request signing or Google application-default credentials, which the fetch-based adapters don't do yet. Use `anthropic`, `openai`, `azure` or `ollama` for now. Contributions welcome; see `docs/decisions-pending/S07.md` for the plan.

To reach Claude models on Bedrock or Vertex today, use [Claude Code as a `cli` provider](#command-line-tools-youre-already-logged-into-cli) with `CLAUDE_CODE_USE_BEDROCK=1` or `CLAUDE_CODE_USE_VERTEX=1` and that cloud's credentials.

## Mock (tests and demos)

```json
{ "ai": { "provider": "mock", "recordingsDir": "./recordings" } }
```

Answers from recorded responses (JSON files with `request.judge` plus an exact `request.input` or a partial `request.match`, and a `response`). Unknown input gets a deterministic `uncertain` answer. Results from the mock provider are not real AI results; never report them as such.

## Recommendations

```json
{ "ai": { "provider": "anthropic", "model": "<model>", "recommend": true } }
```

Or `clear-a11y scan <url> --recommend` (also on `retest`). Off by default.

- **Off:** each AI finding has the verdict and a short reason. The model isn't asked for anything else: the JSON schema sent to it has no `suggestion` field.
- **On:** each failing element also gets a suggested alt text, label or message. For an image set, every image gets its own suggestion and they are written to work together; an empty one means "make it decorative" (`alt=""`). Uncertain answers and passes never carry one.
- **Always marked.** `report.json`: `evidence.data.recommendation` with `aiGenerated: true`, `provider`, `model` and `judge`; `fix` starts with `AI-generated suggestion: "…"`. HTML: a separate "AI-generated suggestion" entry naming the provider and model, next to the rule's own "How to fix". SARIF: `properties.suggestion` and `aiGenerated: ["suggestion"]`. Text output: one marked line.
- **Never changes the tier**, the confidence or the finding id. A suggestion is the model's opinion of a fix, not evidence. Check it before you use it.
- Costs more output tokens per failing element. See [ADR 0020](adr/0020-ai-recommendations.md).

## Cost and time controls

| Option                  | Default | Effect                                                           |
| ----------------------- | ------- | ---------------------------------------------------------------- |
| `maxCandidatesPerJudge` | 8       | Questions per judge per page and state.                          |
| `maxCallsPerPage`       | 40      | Requests per page and state.                                     |
| `maxCallsPerScan`       | 200     | Requests per scan.                                               |
| `judges`                | all     | Run only some judges (web and native share the list).            |
| `images`                | true    | Send image crops to the alt-text and native label judges.        |
| `recommend`             | false   | Ask for suggested text on failing elements (more output tokens). |
| `timeoutMs`             | 60000   | Per request.                                                     |

The runner gives each engine the scan's `timeoutMs` (30 s by default) per page and state; the AI engine plans for 80% of it and skips what doesn't fit. Raise `timeoutMs` for large pages with a remote provider. `--ai` raises it to 180000 for you when your config file doesn't set it.
