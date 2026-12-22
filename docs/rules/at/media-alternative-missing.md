---
id: at/media-alternative-missing
title: Media without a transcript or audio description
engine: engine-at
wcag: [1.2.1, 1.2.3, 1.2.5]
tier: needs-review
---

# Media without a transcript or audio description

**Rule:** `at/media-alternative-missing` · **WCAG:** 1.2.1, 1.2.3, 1.2.5 · **Tier:** `needs-review` · **Engine:** `engine-at`

## What it catches

Prerecorded media the visitor can play, missing the alternative WCAG asks for:

- **Audio only** (`<audio>`) with no transcript next to it: 1.2.1.
- **Video** with no audio description (`<track kind="descriptions">` or a link to an "audio-described version") and no transcript: 1.2.3, 1.2.5 and 1.2.1 (if the video turns out to be silent).
- **Video** with a transcript but no audio description: 1.2.5 only, because 1.2.3 accepts a full text alternative instead of audio description.

"Next to it" means inside the player's `figure`, `section`, `article`, list item or region (or its parent): a link, button, `summary`, heading or caption whose text contains "transcript", or the media's `aria-describedby` text. Live sources and hidden background audio are skipped (1.2.1, 1.2.3 and 1.2.5 are about prerecorded content; background audio is covered by `at/audio-autoplay-no-control`).

The visible text just before and after the player (two blocks each side) is read too:

- **A text alternative in place.** A block of at least 100 characters that refers to the media from where it sits ("The above audio contains the following speech: ...", or "The video below shows ..." before it) counts as a transcript.
- **A media alternative for text.** A sentence that labels the media as repeating the text ("See the video below to watch the same information again in video form", "You can also listen to the audio file below to hear the above part of the speech"), with at least 150 characters of other text around it. WCAG exempts such media from 1.2.1, and it is not synchronized media, so 1.2.3 and 1.2.5 don't apply. The label must be clear, as WCAG's definition asks.

Text hidden with `display: none` is not read, so a label that points at hidden text is still reported.

### Comparing the text with the media's own words

When the text next to the player is what the media counts on (a transcript in place, or a labelled media alternative for text), the rule compares it with the words the media carries that can be read without listening to it:

- the player's `<track kind="captions">` and `<track kind="descriptions">` files (WebVTT), in the media's language or with no `srclang`, and `<track kind="subtitles">` only when its `srclang` names the media's language (subtitles are often a translation);
- a linked transcript next to the player (a link whose text contains "transcript"), read from the page's main content without its navigation, header, footer and forms.

Only files on the page's own origin are fetched (http or https), at most 10 per page, each cut at 100,000 characters and abandoned after 3 seconds. A track must start with the `WEBVTT` signature, so an error page served in its place is not compared. Nothing in a fetched file runs.

The measure is word coverage: the share of the reference's distinct content words (stop words dropped, plurals folded) that the text next to the player also has. Extra words in the text never lower it. Captions are the words spoken, and a transcript of the same speech repeats nearly all of them, so the text no longer counts when:

- it has **less than 80%** of the reference's content words, **and** at least **5** are missing (about one short sentence). A reference with fewer than 12 content words isn't measured (a short clip says too little to compare), and neither is text in a script written without spaces between words.
- The finding is then `needs-review`, and the question quotes the reference sentence with the most missing words.
- It is `likely` only when a **track** shows a large gap: less than 50% covered and at least 10 words missing, but at least 15% shared. Below 15% the two texts share almost nothing, which more likely means another language or another recording, so it stays a question. A linked transcript page is never `likely`, since it can hold words the text rightly leaves out.

When the text no longer counts, the media is judged as if it weren't there: a "media alternative for text" that says less than its video is not one, so the video needs captions (`at/media-captions-missing`) and an audio description or full text alternative (this rule). A linked transcript still counts as a transcript. The finding's `evidence.data.textGap` records the source, its URL, the coverage, the missing words and the sentence quoted.

Without a track or a linked transcript, whether the text really says everything the media does can't be told from the page. A transcript with a wrong sentence, or text one sentence shorter than the video, looks the same as a correct one, so this check trusts the page's own words for it. W3C ACT e7aa44 Failed Example 1 and c5a4ea Failed Example 3 are such pages: neither references a track or a transcript, so this comparison doesn't apply to them. Comparing with what the media itself says (speech-to-text, frame descriptions) is the AI layer's work ([#400](https://github.com/greenpioneersolutions/clear-a11y/issues/400)).

## Who it affects

- Deaf and hard of hearing people need a transcript of audio-only content.
- Blind and low-vision people miss information that is only shown (on-screen text, actions, scene changes) unless it is described.
- Deafblind people use transcripts with a braille display.

## Tier

`needs-review` (`likely` for a large gap between the text next to the player and its own track, as above). Whether a video's visuals carry information the soundtrack never mentions is a human judgment (a talking head needs no description), and a transcript may live on another page. See [Understanding 1.2.1](https://www.w3.org/WAI/WCAG22/Understanding/audio-only-and-video-only-prerecorded.html), [Understanding 1.2.3](https://www.w3.org/WAI/WCAG22/Understanding/audio-description-or-media-alternative-prerecorded.html) and [Understanding 1.2.5](https://www.w3.org/WAI/WCAG22/Understanding/audio-description-prerecorded.html).

## How to fix

Link a full transcript right next to the player, and for video provide an audio description:

```html
<figure>
  <video controls>
    <source src="assembly.mp4" type="video/mp4" />
    <track kind="captions" src="assembly.en.vtt" srclang="en" label="English" />
  </video>
  <figcaption>
    <a href="#transcript">Read the transcript</a> or
    <a href="assembly-described.mp4">watch the audio-described version</a>.
  </figcaption>
</figure>
```

## Examples

- Barrier: [`fixtures/site/wcag/1-2-3-media-alternative-for-text-incomplete.html`](../../../fixtures/site/wcag/1-2-3-media-alternative-for-text-incomplete.html) (a video labelled as repeating the text, whose captions give two steps the text leaves out), [`fixtures/site/wcag/1-2-1-audio-only.html`](../../../fixtures/site/wcag/1-2-1-audio-only.html) and [`fixtures/site/wcag/1-2-3-media-alternative.html`](../../../fixtures/site/wcag/1-2-3-media-alternative.html) and [`fixtures/site/wcag/1-2-5-audio-description.html`](../../../fixtures/site/wcag/1-2-5-audio-description.html)
- Correct pattern: [`fixtures/site/wcag/1-2-1-audio-only-ok.html`](../../../fixtures/site/wcag/1-2-1-audio-only-ok.html), [`fixtures/site/wcag/1-2-1-audio-text-in-place-ok.html`](../../../fixtures/site/wcag/1-2-1-audio-text-in-place-ok.html) (the words printed below the player), [`fixtures/site/wcag/1-2-3-media-alternative-for-text-ok.html`](../../../fixtures/site/wcag/1-2-3-media-alternative-for-text-ok.html) (a video labelled as repeating the text), [`fixtures/site/wcag/1-2-3-media-alternative-for-text-complete-ok.html`](../../../fixtures/site/wcag/1-2-3-media-alternative-for-text-complete-ok.html) (the same video, with text that has every step of its captions) and [`fixtures/site/wcag/1-2-3-media-alternative-ok.html`](../../../fixtures/site/wcag/1-2-3-media-alternative-ok.html) and [`fixtures/site/wcag/1-2-5-audio-description-ok.html`](../../../fixtures/site/wcag/1-2-5-audio-description-ok.html)
