# @clear-a11y/engine-voice

Voice control engine: simulates spoken commands ("click Subscribe", "show numbers") against the accessibility tree, the way Dragon, Apple Voice Control and Windows Voice Access resolve them, and reports the controls a voice user can see but can't reach by saying what they see.

Part of [Clear A11Y](https://github.com/greenpioneersolutions/clear-a11y). Engines are run by `@clear-a11y/runner`; you rarely use them directly.

## Install

```sh
pnpm add @clear-a11y/engine-voice
```

## Usage

```ts
import { createVoiceEngine } from '@clear-a11y/engine-voice';

const engine = createVoiceEngine();
const findings = await engine.run(pageContext); // PageContext from @clear-a11y/browser
```

The engine is on by default. Turn it off with `"engines": { "voice": false }`, or tune it in the `voice` config section:

```jsonc
{ "voice": { "maxControls": 300, "maxClickables": 60 } }
```

`maxControls` (default 300) is a read cap: the engine is meant to read every visible control on the page. When the collection reaches it with more actionable controls left in the accessibility tree (a page with exactly `maxControls` controls doesn't count), the controls after the limit went unread, so the engine lists that page view in `incompletePages` with reason `cap`, once for each rule that reads the controls (`voice/no-match`, `voice/ambiguous-name`, `voice/no-visible-label`). Diffs and retests then don't call those rules' findings fixed on that page view, and in run analytics the run becomes `partial` and the page view leaves the page hashes. Raise `maxControls` to trade that back. `maxClickables` (default 60) is a sampling cap: reaching it is not reported, so `voice/non-actionable-match` and `voice/hidden-from-numbers` findings beyond it can look fixed (ADR 0026, decision 51).

## How it works

Voice software looks for an **actionable** node of the accessibility tree whose **accessible name** matches the spoken words. An exact name beats a name that starts with the words, which beats one that contains them. One match is clicked; several are numbered; no match does nothing. "Show numbers" numbers every visible actionable node.

1. **Collect** (read-only, through the Chrome DevTools Protocol): every visible actionable node with its accessible name and its **visible label** (its own text, a `<label>`, `aria-labelledby`, a short adjacent text, the nearest short text beside or above a field named by `aria-label` that nothing connects to it, or a placeholder), read as the page draws it: clipped text left out, CSS `::before`/`::after` text in, icon-font words treated as icons (`labelPieces` and `renderedLabelText` from `@clear-a11y/browser`), plus elements that look clickable (their own click listener, `onclick`, or a tab stop with a pointer cursor) but are not exposed as controls.
2. **Speak** each visible label against the collected controls with small pure functions (`resolveCommand`, `matchKind`, `spokenPhrases`, `pickNearbyLabel`) that are unit tested without a browser. Words are matched with `matchLabel` from `@clear-a11y/browser`, which splits Japanese, Chinese and Thai text into words with `Intl.Segmenter` in the control's language; menu items are also tried without the keyboard shortcut they show ("Rename F2").
3. **Report** what a voice user would hit, with the command tested (`evidence.announcement`) and, for `voice/no-match`, a suggested name that starts with the visible label. `voice/no-visible-label` skips rows of 3 or more sibling dots whose names differ only by a number (`findNumberedSets`: carousel and pager dots), because a voice user can predict those names. The engine never clicks anything, so it doesn't change the page.

## Rules

| Rule                                                                              | WCAG  | Tier         | Catches                                                                                                                                                                                                |
| --------------------------------------------------------------------------------- | ----- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`voice/no-match`](../../../docs/rules/voice/no-match.md)                         | 2.5.3 | likely       | Saying the visible label reaches nothing, or only other controls                                                                                                                                       |
| [`voice/ambiguous-name`](../../../docs/rules/voice/ambiguous-name.md)             | 2.4.6 | needs-review | Several buttons share one name (links of that name join the group), so every command for them needs a number; each control's role and name in the evidence, lower confidence when only one is a button |
| [`voice/non-actionable-match`](../../../docs/rules/voice/non-actionable-match.md) | 4.1.2 | likely       | Text that acts like a control but is not exposed as one: saying it clicks nothing                                                                                                                      |
| [`voice/no-visible-label`](../../../docs/rules/voice/no-visible-label.md)         | 2.4.6 | needs-review | Icon-only controls with an unconventional name the user has to guess                                                                                                                                   |
| [`voice/hidden-from-numbers`](../../../docs/rules/voice/hidden-from-numbers.md)   | 4.1.2 | likely       | Clickable elements with no speakable text that "show numbers" gives no number                                                                                                                          |

`voice/no-match` is `needs-review` instead when the label it read is a placeholder, or text near a field that may not be its label.

None of these rules reports a `violation`: the engine models voice software rather than running it, and real products differ in details (some match words anywhere in a name, some also search visible text).

## Documentation

- Website: https://greenpioneersolutions.github.io/clear-a11y/ (why it matters, how it works, where it is going)
- Docs: https://greenpioneersolutions.github.io/clear-a11y/docs/ (rules reference, configuration, how coverage is measured)
- Source: https://github.com/greenpioneersolutions/clear-a11y/tree/main/packages/engines/voice
- The voice-control persona (`@clear-a11y/ai`) uses the same model to try whole tasks by voice: see [docs/personas.md](../../../docs/personas.md).

## Development

```sh
pnpm nx test @clear-a11y/engine-voice              # unit tests (no browser)
pnpm nx test-integration @clear-a11y/engine-voice  # Playwright against fixtures/
```

Add a rule with `pnpm nx g @clear-a11y/workspace-plugin:rule --engine=voice --name=<rule-name> --wcag=<sc>`.
