---
axe: video-caption
title: Video without a captions track
wcag: [1.2.2]
---

# Video without a captions track

**Rule:** `static/video-caption` · **WCAG:** 1.2.2 · **Tier:** always `needs-review` (axe can't tell whether a video needs captions) · **Engine:** `engine-static` (axe-core rule `video-caption`)

## What it catches

A `<video>` element with no `<track kind="captions">` inside it. Captions are the text version of everything you can hear in the video, shown in time with it: who is speaking, what they say, and sounds that matter, such as "[door slams]" or "[upbeat music]".

axe passes a video only when it finds that track. It never reports a `violation`, only a question for a person, because from the markup alone it can't tell:

- whether the video has speech or meaningful sound at all (a silent animation needs no captions);
- whether the captions are burned into the picture (open captions), or added by script or by the video stream itself;
- whether the captions file exists, loads, and matches what is said.

A track with `kind="subtitles"` doesn't count. Subtitles usually translate the dialogue for people who can hear the rest. A muted video that plays on its own as decoration is still asked about; answer "no" if it has no sound that matters.

axe doesn't load the video to decide, so a page with a broken or slow video gets the same result. Clear A11Y's [`at/media-captions-missing`](../at/media-captions-missing.md) asks the same question with more context: it sees captions tracks added from script, skips muted decorative loops, and also covers live video (1.2.4).

## Who it affects

Deaf and hard of hearing people miss everything that is said. People watching with the sound off, in an office, on a train or next to a sleeping child, miss it too, and so do people who understand the language better in writing than spoken.

## How to fix

Write a captions file in WebVTT format and add it with a `<track>` element. Each cue has a start time, an end time and the text shown during that time:

```text
WEBVTT

00:00:00.000 --> 00:00:04.000
[Upbeat music]

00:00:04.000 --> 00:00:09.000
Narrator: Fitting a bike stand takes two minutes and one tool.
```

```html
<!-- Before -->
<video src="/media/bike-stand.mp4" controls></video>

<!-- After -->
<video src="/media/bike-stand.mp4" controls>
  <track kind="captions" src="/media/bike-stand.en.vtt" srclang="en" label="English" />
</video>
```

Check these too:

- **Captions are more than the words.** Name the speaker when it isn't obvious, and describe sounds that matter.
- **Machine-made captions need a human pass.** Automatic speech recognition gets names, numbers and technical words wrong.
- **A captions file from another domain** needs CORS headers on that server and `crossorigin` on the `<video>`, or the browser won't load it.
- **A transcript is good to have as well**, but it doesn't replace captions for a video.
- **Captions cover what is heard; audio description covers what is only seen.** A video that shows information the soundtrack doesn't say needs audio description too (WCAG 1.2.5). Clear A11Y's [`at/media-alternative-missing`](../at/media-alternative-missing.md) checks for it.

**React:** `srclang` is written `srcLang` in JSX. **Vue:** nothing differs.

## Correct pattern

A product tour video with an English captions track, an audio description track and a link to the transcript. It doesn't play until the visitor presses play. Browsers don't read a descriptions track aloud on their own, so for a video with a lot to describe, a link to a version with the description in its soundtrack works for more people.

```html
<h2>Take the product tour</h2>
<video controls preload="none" width="280" height="158">
  <source src="/_assets/media/product-tour.mp4" type="video/mp4" />
  <track kind="captions" src="/_assets/media/product-tour.en.vtt" srclang="en" label="English" />
  <track
    kind="descriptions"
    src="/_assets/media/product-tour.descriptions.vtt"
    srclang="en"
    label="Audio descriptions"
  />
</video>
<p>Two minutes. <a href="#transcript">Read the transcript</a></p>
<h3 id="transcript">Transcript</h3>
<p>[Upbeat music] Narrator: Planner keeps every project in one place.</p>
```

## Retest

Scan the page again with only the static layer, which runs axe-core:

```sh
clear-a11y scan http://localhost:3000/tour --engines static
```

Or check every finding from an earlier report, including this one ([Retest](../../retest.md)):

```sh
clear-a11y retest audit-1/report.json
```

A finding counts as fixed when `static/video-caption` no longer fires on that video. That only shows a captions track is there: play the video with captions on and the sound off, and check that you can follow it.

## Examples

- Barrier: [`fixtures/site/wcag/1-2-2-captions.html`](../../../fixtures/site/wcag/1-2-2-captions.html) (a product tour with an audio description track and a transcript, but no captions)
- Correct pattern: [`fixtures/site/static/video-caption-ok.html`](../../../fixtures/site/static/video-caption-ok.html) (the code above)

## Further reading

- [axe-core rule `video-caption` on Deque University](https://dequeuniversity.com/rules/axe/4.14/video-caption)
- [Understanding SC 1.2.2 Captions (Prerecorded)](https://www.w3.org/WAI/WCAG22/Understanding/captions-prerecorded.html) (W3C)
- [Captions/Subtitles](https://www.w3.org/WAI/media/av/captions/) (W3C Making Audio and Video Media Accessible)
- Related Clear A11Y rule: [`at/media-captions-missing`](../at/media-captions-missing.md)
