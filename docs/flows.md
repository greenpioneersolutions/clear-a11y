# Recorded flows (file format)

> **Not runnable yet.** This page describes the flow file format and how it is checked. Clear A11Y can validate a flow file today (`parseFlow` in `@clear-a11y/core`), but it doesn't replay flows yet: the step runner, the `--flow` option and the report view come in the next part of [#119](https://github.com/greenpioneersolutions/clear-a11y/issues/119). The design is in [ADR 0035](adr/0035-recorded-flow-format.md) (the format) and [ADR 0036](adr/0036-flow-credentials.md) (credentials).

A recorded flow describes a journey through a site, such as "sign in, add a book to the basket, check out", so a scan can reach pages that need a form filled in or a button pressed. A flow is a small JSON file, conventionally named `*.flow.json`. It is data, not code: it lists steps, and Clear A11Y decides how to carry each one out.

```json
{
  "format": "clear-a11y-flow",
  "version": 1,
  "id": "checkout",
  "name": "Sign in, add a book to the basket and check out",
  "start": "https://shop.example.test/",
  "steps": [
    { "do": "go", "url": "/sign-in" },
    { "do": "scan", "state": "sign-in" },
    { "do": "type", "target": { "label": "Email" }, "value": "${env:CLEAR_A11Y_FLOW_SHOP_USER}" },
    { "do": "type", "target": { "label": "Password" }, "value": "${secret:shop-password}" },
    { "do": "click", "target": { "role": "button", "name": "Sign in" } },
    { "do": "waitFor", "text": "Your account" },
    { "do": "go", "url": "/basket" },
    { "do": "scan", "state": "basket" }
  ]
}
```

## Top-level fields

| Field            | Required | What it is                                                                                                                                 |
| ---------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `format`         | yes      | Always `"clear-a11y-flow"`.                                                                                                                |
| `version`        | yes      | `1`. A file with a newer version is refused with a message naming both versions.                                                           |
| `id`             | yes      | Letters, digits and dashes, up to 40 characters, unique within a run. Findings at a `scan` step get the page state `<id>/<state>`.         |
| `name`           | yes      | Plain words, shown in reports. Up to 200 characters.                                                                                       |
| `start`          | yes      | The absolute `http://` or `https://` URL the flow opens first.                                                                             |
| `steps`          | yes      | 1 to 200 steps, with 1 to 50 `scan` steps.                                                                                                 |
| `viewports`      | no       | Names from the config's `viewports`. The flow runs only at those.                                                                          |
| `restore`        | no       | `"replay"` (the default) lets engines that reset the page replay the flow up to a `scan` step. `"none"` is for journeys with side effects. |
| `startSignedOut` | no       | `true` starts without the session in `auth.storageState`, for example to scan the sign-in page itself.                                     |

## Steps

| Step      | Fields                                      | What it does                                                                      |
| --------- | ------------------------------------------- | --------------------------------------------------------------------------------- |
| `go`      | `url`                                       | Loads the URL, resolved against `start` when it is relative.                      |
| `click`   | `target`                                    | Clicks the target.                                                                |
| `type`    | `target`, `value`                           | Clears the field and types the value (literal text or one placeholder).           |
| `select`  | `target`, `option`                          | Chooses an option of a `<select>` by its visible text or its value.               |
| `check`   | `target`, optional `checked` (default true) | Checks or unchecks a checkbox or radio button.                                    |
| `press`   | `key`, optional `target`                    | Presses one key: `Enter`, `Escape`, `Tab`, `Space`, an arrow key, or a character. |
| `waitFor` | exactly one of `target`, `text`, `url`      | Waits until the target or text is visible, or the address contains `url`.         |
| `scan`    | `state`                                     | Scans the page as it is now. `state` is letters, digits and dashes, unique.       |

Every step may also have `timeoutMs` (default 10,000, at most 60,000) and `note` (a comment for people).

## Targets

A target names one element. Prefer the first two: a flow that finds its controls by name is also checking that those controls have names.

- `{ "role": "button", "name": "Sign in" }`: ARIA role and accessible name.
- `{ "label": "Email" }`: a form field by its label.
- `{ "text": "Your account" }`: an element by its visible text.
- `{ "css": "#email" }`: a CSS selector, for elements with no usable name. It is always used as CSS: Playwright selector chains (`>>`) and engines such as `xpath=`, `text=` or `internal:` are refused.

## Passwords never go in the file

A `type` value is either literal text (for test data that isn't secret, such as a search term) or exactly one placeholder:

- `${env:CLEAR_A11Y_FLOW_NAME}` reads an environment variable. Only names that start with `CLEAR_A11Y_FLOW_` are allowed, so a flow from someone else can't type `GITHUB_TOKEN` or a cloud key into a page they can read.
- `${secret:name}` reads `name` from the local secrets file, `.clear-a11y/secrets.json` by default (`flows.secretsFile` in the config). The file must be ignored by git and readable only by you (`chmod 600`).

A placeholder is the whole value. Write `$${` for literal text that contains `${`. Literal text typed into a password, one-time-code or payment field is refused: those need a placeholder. Values from placeholders are replaced with `[redacted]` in findings, reports and logs.

## Limits

Flow files are untrusted input, like page content. Before anything runs, the whole file is checked:

- at most 256 KiB, 200 steps and 50 `scan` steps;
- names, labels, text and notes up to 200 characters; ids and state labels up to 40;
- unknown fields and unknown step kinds are refused, not ignored;
- `start` and `go` URLs must be `http:` or `https:` (no `javascript:`, `data:`, `file:` and so on) and can't contain a user name or password;
- there is no step that runs JavaScript, uploads or downloads a file, or changes browser settings.

## Config

```json
{
  "flows": {
    "files": ["flows/checkout.flow.json"],
    "allowOrigins": ["https://login.example.com"],
    "secretsFile": ".clear-a11y/secrets.json"
  }
}
```

Only flows you list run; nothing searches a folder for flow files. A flow may visit the origins of the run's targets and the origins in `flows.allowOrigins` (plain `http://` or `https://` origins, no paths or wildcards). A flow file can't add origins.

## Validating a flow in code

```ts
import { formatFlowIssues, parseFlow } from '@clear-a11y/core';

const result = parseFlow(await readFile('flows/checkout.flow.json', 'utf-8'));
if (!result.ok) console.error(formatFlowIssues(result.issues)); // "steps[3].target.css: ..."
```
