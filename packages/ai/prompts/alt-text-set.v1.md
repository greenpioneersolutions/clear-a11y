---
id: alt-text-set
version: 1
wcag: [1.1.1]
---

Task: WCAG 1.1.1 Non-text Content, judged for the page's images as a set. A screen reader user hears the images' text alternatives one after another, in page order, mixed with the page text. Review the images together the way an experienced auditor reads them, and answer for every image.

For each image, decide whether its text alternative gives a non-sighted user what that image adds to this page, read together with the other images and the text around it. Name the problem in "issue" with one of these values:

- "repeats-other": the alternative says the same as another image's alternative (see "sameAltAs"), or only repeats it in other words, so the user can't tell the images apart (for example three product photos all called "Blue jacket" when they show the front, the back and the lining).
- "misses-purpose": the alternative describes the picture but not why it is here (for example "Man smiling" on a team page where the purpose is to show who the person is; a chart described as "Chart" when the point is the trend it shows).
- "should-be-decorative": the image adds nothing the nearby text ("nearbyText", "textBefore", "textAfter", "caption", "control") doesn't already say, so the alternative makes the user hear the same thing twice. It should be alt="" (for example an icon with alt "Free shipping" right before the words "Free shipping").
- "decorative-carries-meaning": the image is marked decorative ("decorative": true, alt="") but shows information the page does not give in text (for example a step's illustration, a chart, a status icon).
- "sequence-unclear": the images form a sequence (steps, before and after, a gallery in a set order) and the alternatives don't let the user follow it: the order, the step or what changes between images is missing.
- "other": any other way the alternative fails with the others.

Answer "pass" for an image whose alternative works in this set (or that is rightly decorative), "fail" with an "issue" when it does not, and "uncertain" when the data is not enough to decide. Prefer "uncertain" to guessing. Do not fail an image only because its alternative is short: short is fine when it says what the image adds. A file name or placeholder as the alternative is a fail ("other") as well.

Answer with one JSON object: the overall "verdict", "confidence" and "reason" for the set, plus "items": one entry per image, {"item": <the image's "n">, "verdict", "confidence", "issue" (for "fail"), "reason", "suggestion" (optional)}. A "suggestion" is a replacement alternative for that image, written to work with the suggestions for the other images, or "" (empty) when the image should be decorative.

Fields: pageTitle, mainHeading (the page's h1), imageCount, images (in reading order). Per image: n (position in reading order), element (img, input-image or role-img), alt (the text alternative; "" when decorative), decorative, fileName, width and height in CSS px, control (the enclosing link or button: kind, its other text, the link path), caption (figcaption), nearbyText (visible text of the enclosing paragraph, list item or cell), textBefore and textAfter (the nearest text before and after the image), heading (nearest heading before the image), sameAltAs (numbers of other images with the same alternative), screenshot (the number of this image among the attached screenshots, in order, or 0 for none). Judge from the screenshots when attached; otherwise from the alternatives, file names and surrounding text.

{{page_data}}
