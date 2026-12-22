---
axe: no-autoplay-audio
title: Sound that plays on its own
wcag: [1.4.2]
---

# Sound that plays on its own

**Rule:** `static/no-autoplay-audio` · **WCAG:** 1.4.2 · **Tier:** always `needs-review` (axe asks a person to confirm every failure) · **Engine:** `engine-static` (axe-core rule `no-autoplay-audio`)

## What it catches

An `<audio>` or `<video>` with the `autoplay` attribute that may play sound for more than 3 seconds with no way on the element to stop it. How axe decides:

- Media with the `muted` attribute is skipped, and so is media with no source.
- Media that loops passes only if it has the `controls` attribute.
- Other media passes if it plays for 3 seconds or less (axe reads its length, and honors a `#t=` time range in the source URL), or if it has `controls`.
- If the browser hasn't loaded the media's length yet, or can't play the file, axe can't measure it and asks, even when the element has `controls`.

axe never reports this rule as a `violation`. Even when it finds a long clip with no controls, it asks a person to confirm, because a page can offer a way to stop the sound that axe can't see, such as its own pause button. axe only looks at the `controls` attribute.

The engine settles the question itself when the page gives a way to stop the sound: the media shows its own controls, a visible, enabled button, switch or checkbox names it in `aria-controls`, or one is named with "pause", "stop", "mute", "unmute" or "volume" (ACT rule 80f0bf's Passed Example 3 has custom Play and Mute buttons). Then the question is dropped. A page with no such control keeps the question. A "Play" button alone doesn't count: SC 1.4.2 asks for a way to pause or stop the audio, or to set its volume.

axe doesn't see sound started by script (`new Audio().play()`, or the Web Audio API). Browsers often block sound that starts on its own, but not always: a visitor may have allowed it, or may have interacted with your site before. Clear A11Y's [`at/audio-autoplay-no-control`](../at/audio-autoplay-no-control.md) looks for the same barrier and does recognize a pause, stop or mute button that controls the media.

## Who it affects

Screen reader users hear the page through speech. Music or a voice that starts on its own talks over their screen reader, and they may not be able to hear enough to find the control that stops it. People with attention or sensory processing difficulties find sudden sound distracting or distressing, and people in a quiet place get a nasty surprise.

## How to fix

Don't start sound on its own. Show the player and let visitors press play.

```html
<!-- Before: background music that starts on its own and loops -->
<audio src="/media/welcome.mp3" autoplay loop></audio>

<!-- After: nothing plays until the visitor chooses -->
<audio src="/media/welcome.mp3" controls></audio>
```

If sound really must start on its own:

- **Start muted** with the `muted` attribute, and offer an unmute button.
- **Keep it to 3 seconds or less.**
- **Or give it a pause or stop control** at the very start of the page, where keyboard and screen reader users reach it first. The native `controls` attribute is the simplest one. WCAG also accepts a volume control of its own, separate from the computer's volume.

**React:** write `autoPlay` in JSX. **React and Vue** can set `muted` as a DOM property without writing the `muted` attribute that axe looks for. If a muted element is still reported, check it in your browser's developer tools.

## Correct pattern

A podcast page: the player has controls and no `autoplay`, so nothing plays until the visitor presses play. A transcript is offered for people who can't listen.

```html
<h2>Episode 12: Running in the rain</h2>
<audio controls preload="none" src="/_assets/media/podcast-episode-12.mp3"></audio>
<p><a href="#transcript">Read the transcript</a></p>
<h3 id="transcript">Transcript</h3>
<p>Ana: Welcome back. This week we talk about kit for wet weather runs.</p>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/ --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/no-autoplay-audio` no longer fires on that element. Then load the page with your speakers on: you should hear nothing until you press play.

## Examples

- Barrier: [`fixtures/site/wcag/1-4-2-audio-control.html`](../../../fixtures/site/wcag/1-4-2-audio-control.html) (background music that starts on its own and loops, with no controls)
- Correct pattern: [`fixtures/site/static/no-autoplay-audio-ok.html`](../../../fixtures/site/static/no-autoplay-audio-ok.html) (the code above)
- Correct pattern: [`fixtures/site/static/no-autoplay-audio-stop-button-ok.html`](../../../fixtures/site/static/no-autoplay-audio-stop-button-ok.html) (a greeting that plays by itself, with a "Stop the greeting" button first on the page)

## Further reading

- [axe-core rule `no-autoplay-audio` on Deque University](https://dequeuniversity.com/rules/axe/4.14/no-autoplay-audio)
- [Understanding SC 1.4.2 Audio Control](https://www.w3.org/WAI/WCAG22/Understanding/audio-control.html) (W3C)
- Related Clear A11Y rule: [`at/audio-autoplay-no-control`](../at/audio-autoplay-no-control.md)
