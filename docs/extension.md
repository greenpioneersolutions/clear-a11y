# The Chrome extension

The Clear A11Y Chrome extension audits the tab you are looking at: signed in, in whatever state you put it in. It opens as a side panel next to the page. Use it when you want to check a page that a crawler could not reach, such as a checkout half filled in or an admin screen behind a login.

It has two modes:

- **Solo** runs axe-core inside the page. Nothing else to install.
- **Local** pairs with a program on your own computer, the bridge, and runs every Clear A11Y engine (keyboard, states, visual, accessibility tree and more) on the tab.

The design and the security model are in [ADR 0027](adr/0027-chrome-extension.md). Developer notes are in [`apps/extension/README.md`](../apps/extension/README.md) and [`packages/bridge/README.md`](../packages/bridge/README.md).

## Install

The extension is not in the Chrome Web Store yet. Build it and load it unpacked:

```sh
pnpm install
pnpm nx run extension:build
```

Then in Chrome (125 or newer):

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Choose **Load unpacked** and select `apps/extension/dist`.
4. Open the extension's side panel from the toolbar.

The unpacked extension always has the ID `cbfmbgnafidlcfmidaicggbincmphfcb`, and the bridge trusts that ID by default.

### Permissions

The extension asks for `sidePanel`, `storage`, `scripting`, `activeTab`, `debugger` and `tabs`. It can read `localhost` and `127.0.0.1` from the start. For any other site, Chrome asks you once, the first time you scan it. The `debugger` permission is what lets Local mode read your tab; the extension attaches it only to the tab you started a scan on, and only while that scan runs.

## Solo mode

1. Open the page you want to check.
2. Open the side panel. The **Engine** section says "Solo: checks run in this extension".
3. In the **This page** section, choose **Scan this page**. The first time you scan a site, Chrome asks you to allow Clear A11Y access to that site. Allow it, then the scan runs. If you decline, the panel says so; choose **Scan this page** again.
4. Read the findings in the **Results** section. Select a finding to open its **Details**: what it means, the WCAG success criterion and how to fix it.
5. In **Details**, choose **Show on page** to highlight the element on the page. Keyboard findings also have **Show focus path**, which draws a numbered focus path over the page. **Clear overlay** removes it.
6. Choose **Copy for my coding agent** to copy the finding as a prompt you can paste into your coding agent.
7. Choose **Download report (JSON)** to export the findings.

Solo uses the same axe-core layer as the CLI, with the same rule ids, tiers and selectors. It only runs the static checks. There is no HTML report in Solo; export is JSON only. For the full set of checks, use Local mode.

## Local mode

Local mode needs the bridge running on your computer.

### From your clone

In your clone of the Clear A11Y repository, after the [install steps](https://github.com/greenpioneersolutions/clear-a11y#1-install):

```sh
pnpm nx run cli:build                 # once, and after you pull changes
node apps/cli/dist/main.js connect    # or `clear-a11y connect` with the alias from the install steps
```

The bridge prints a pairing code such as `K7QM-3XRT`. Then, in the side panel:

1. In the **Engine** section, leave **Port** at `7341` (or type the port you passed to `--port`) and choose **Connect**.
2. When the panel says "Local engine needs pairing", type the code into **Pairing code from your terminal** and choose **Pair**. The dash is optional.
3. The panel says "Local engine connected". Choose **Disconnect** to go back to Solo.
4. In **This page**, choose **Scan this page**. The first scan of a site asks for access to that site, as in Solo.
5. In **Results**, choose **Download report (JSON)** or **Download report (HTML)**. Local scans are also saved to disk (see Saved reports below).

Flags:

| Flag                    | Default                 | What it does                                                                            |
| ----------------------- | ----------------------- | --------------------------------------------------------------------------------------- |
| `--port`                | `7341`                  | Port to listen on.                                                                      |
| `--host`                | `127.0.0.1`             | Address to listen on. Only loopback addresses are accepted outside the container image. |
| `--extension-id <list>` | the pinned ID           | Extra extension IDs to trust, for example a Chrome Web Store build.                     |
| `-c, --config <file>`   |                         | A Clear A11Y config file (engines, AI provider, run analytics).                         |
| `-o, --out <dir>`       | `.clear-a11y/extension` | Where saved scans go.                                                                   |
| `--no-save`             |                         | Don't save scans to disk.                                                               |

### In a container (Docker or Podman)

Use this if you would rather not install Node and Playwright browsers on your computer. The image works with Docker and with Podman. Build it once from the repository root:

```sh
docker build -f apps/cli/Dockerfile -t clear-a11y/cli .
# or
podman build --format docker --ignorefile apps/cli/Dockerfile.dockerignore -f apps/cli/Dockerfile -t clear-a11y/cli .
```

Then start the local engine. Scans are saved in a named volume:

```sh
docker run --rm -it -p 127.0.0.1:7341:7341 -v clear-a11y-data:/data clear-a11y/cli
# or
podman run --rm -it -p 127.0.0.1:7341:7341 -v clear-a11y-data:/data clear-a11y/cli
```

To save scans into a folder on your computer instead, the two runtimes need different flags; [Running in a container](containers.md#the-chrome-extensions-local-engine-cli-image) has both commands. If saving fails, the scan still finishes and shows its results in the panel; the bridge prints a warning that the report was not saved.

The terminal prints `Clear A11Y engine listening on ws://127.0.0.1:7341`, followed by a note that it is listening on all interfaces inside the container. That is expected: only the `-p 127.0.0.1:7341:7341` mapping decides who can reach it. Keep the `127.0.0.1:` in `-p`. The program inside the container listens on all of the container's addresses (the image sets `CLEAR_A11Y_CONTAINER=1`), and the `127.0.0.1:` prefix is what keeps the port off your network. Without it, other computers on your network could reach the pairing screen.

In a container, interactive checks can't reach a dev server on your computer's `localhost`. The hidden browser runs inside the container, and there `localhost` is the container itself, not your computer. Read-only checks still work on those pages, because they run on your real tab through the extension. To run interactive checks on a local dev server, run `connect` from your clone instead (see [From your clone](#from-your-clone)).

### Pairing

The pairing code has 8 characters, shown as `XXXX-XXXX`. It works once and expires after 10 minutes; the bridge then prints a new one, so the newest code in the terminal always works. After 5 wrong tries the bridge prints a new code. If you connect and don't pair within 5 minutes, the bridge closes the connection; choose **Connect** again. Once you pair, the extension keeps a session token for as long as the bridge process runs. Restarting the bridge means pairing again.

The token is sent only once, when you pair. Each time the extension reconnects, the bridge must first prove it holds the token, and only then does the extension prove the same. A program pretending to be the bridge on that port can't collect the token and can't pass as the bridge.

### What Local mode checks

When you start a scan, the bridge connects to your tab through the extension and runs the engines in two groups:

- **On your real tab, read-only:** the static (axe-core), voice-control and, if you configured an AI provider, AI checks. They read the page as it is, with your login and your data, and change nothing. They take no screenshots of your tab, so these findings have no image. The exception is the AI checks: they need a picture of each image or control they judge, so they scroll to it and capture it. The bridge can only send your tab a short list of read-only commands, and the extension checks that list again.

- **In a separate, hidden browser, only if you allow it:** the interactive engines: keyboard, states, visual, accessibility tree and widgets. They press keys, open menus, resize the window and submit forms. They would disturb the page you are working in, so they run in their own browser instead.

### Interactive checks

Interactive checks are off until you turn them on for a site. When connected to the local engine, the **This page** section shows an **Interactive checks on this site** checkbox. Check it (Chrome may ask for access to the site first). If you do, the bridge launches a headless browser and gives it a copy of your cookies and localStorage for that one site, so it is signed in too. The copy is a temporary file only you can read, and it is deleted when the scan ends. If the bridge crashes before it can delete it, the bridge deletes it the next time it starts. Your own tab is never clicked or resized.

Use interactive checks when you want the full audit. Skip them when the site has actions you do not want repeated (for example a form that sends an email), because the state explorer submits forms in the hidden browser, signed in as you. The choice is remembered per site.

The hidden browser loads the page's URL fresh. It does not see data that only exists in your open tab's memory, such as a half filled form that was never saved.

## Privacy

- Nothing leaves your computer by default. The extension talks only to the bridge on `127.0.0.1`, and the bridge runs the engines locally.
- Page content goes to an AI model only if you configured a provider in the bridge config, and then only to that provider. See [AI providers](providers.md). The default is none.
- The bridge listens on loopback only, requires a pairing code, and accepts connections only from the extension. The full list of protections is in [ADR 0027](adr/0027-chrome-extension.md).
- Run analytics are off by default. If the file passed to `connect --config` sets `analytics.endpoint` (your team's own server), the bridge sends one summary event per Local scan, with the source `extension`: counts and finding ids, never URLs, page text, selectors or screenshots. It is sent after the panel gets its result, whether or not the report was saved, and `DO_NOT_TRACK=1` turns it off. These events count as `partial` and never mark a finding fixed. See [run analytics](../ENTERPRISE.md#analytics-proving-scans-ran-before-handoff).
- Solo mode never sends a run event. It has no bridge, and the extension makes no network calls of its own.
- Saved scans are written to your disk and contain page text and selectors. Don't commit `.clear-a11y/` to a public repo if you scanned a signed-in page.

## Saved reports

Each Local scan is saved to `.clear-a11y/extension/<yyyymmdd-hhmmss>-<id>/` as `report.json` and `report.html`. They are normal Clear A11Y reports, so everything that reads a report reads these:

```sh
clear-a11y review .clear-a11y/extension/20261206-101500-ab12cd/report.json
clear-a11y retest .clear-a11y/extension/20261206-101500-ab12cd/report.json
clear-a11y issues .clear-a11y/extension/20261206-101500-ab12cd/report.json
clear-a11y fix    .clear-a11y/extension/20261206-101500-ab12cd/report.json
```

See [guided review](review.md), [retest](retest.md), [ticket export](tickets.md) and [fix pull requests](fixes.md). Pass `--no-save` to `connect` to skip saving.

Each saved scan also gets one line in the project's scan index, `.clear-a11y/index.jsonl` in the folder you ran `connect` from ([RFC 0002](rfcs/0002-scan-index-and-coverage.md)), with source `extension`, the folder name as its scan id, and the page views it checked. It is written after the panel gets its result. It stays on your machine; set `"index": { "enabled": false }` in the `--config` file to turn it off, or `index.path` to move it. Unsaved scans (`--no-save`) aren't indexed.

## Limits

- **The debugging banner.** While a Local scan runs, Chrome shows "Clear A11Y started debugging this browser". That is Chrome telling you the debugger is attached. It goes away when the scan ends. Closing it stops the scan.
- **Chrome pages.** `chrome://` pages, the Chrome Web Store and other extensions' pages can't be scanned. Chrome does not allow it.
- **Cross-origin iframes.** Content in an iframe from another site is only partly reachable. Findings inside it may be missing.
- **Solo finds less.** It runs axe-core only, so it does not check focus order, reflow, target size, state changes or widget keyboard behavior.
- **One tab at a time.** The bridge scans the tab you started on and refuses to touch any other.
- **Ten-minute limit.** A Local scan that runs longer than 10 minutes is stopped with "The scan took too long and was stopped."

## Troubleshooting

**The panel says it cannot find the local engine.** Check that `clear-a11y connect` is running and the port matches (default `7341`). If you used a container, check that `-p 127.0.0.1:7341:7341` is in the command.

**The bridge refuses my extension.** It only trusts the pinned unpacked ID by default. Check the ID on `chrome://extensions`; if it differs (a store build or a rebuilt copy with its own key), run `clear-a11y connect --extension-id <id>`.

**"The program on port 7341 could not prove it is the Clear A11Y engine you paired with".** Something other than the bridge you paired with is listening on that port. Find and stop it (on macOS or Linux, `lsof -i :7341`), then start `clear-a11y connect` and pair again.

**The extension and the CLI don't match.** The extension and the bridge use different protocol versions. Update both to the same release.

**"Pairing took too long".** You connected but did not pair within 5 minutes. Choose **Connect** again and enter the newest code from the terminal.

**A scan fails with "Not available through the Clear A11Y extension relay".** The scan tried a command the relay does not allow; the message names it. This can happen after a Playwright upgrade. File an issue with the message.

**The pairing code is rejected.** Codes work once and expire after 10 minutes, and five wrong tries replace the code. Use the newest code in the terminal. Codes use uppercase letters and digits, and leave out the look-alikes `0`, `O`, `1`, `I` and `L`.

**The bridge refuses to start with a non-loopback host.** That is deliberate. Only the container image may listen on other addresses, and you should then publish the port with `127.0.0.1:` as shown above.

**"Clear A11Y needs access to this site".** Chrome has not given the extension access to the site yet. Choose **Scan this page** again and allow access when Chrome asks.

**"Chrome does not let extensions check this page".** It is a Chrome page or the Web Store. Open a normal web page.

**Interactive checks did not run.** You declined them for this site, the tab moved to a different site after you chose **Scan this page** (interactive checks only run on the site you allowed), the page is a `localhost` dev server and the bridge runs in a container, or the bridge could not start a browser. Install one with `pnpm exec playwright install chromium`, then allow interactive checks for the site again.

**The debugging banner stays after a scan.** Close the side panel or the tab; Chrome detaches the debugger. If it keeps happening, file an issue with the bridge's terminal output.

## What's next

Planned, not built: Team mode (connect to the [self-hosted server](self-hosting.md) with per-user identity), guided review inside the extension, flow recording into Playwright tests and scheduled scans, and a Chrome Web Store listing. See the [roadmap](ROADMAP.md).
