---
id: keyboard/keyboard-trap
title: Keyboard trap
engine: engine-keyboard
wcag: [2.1.2]
tier: violation
---

# Keyboard trap

**Rule:** `keyboard/keyboard-trap` · **WCAG:** 2.1.2 · **Tier:** `violation` · **Engine:** `engine-keyboard`

## What it catches

Once focus enters part of the page, Tab, Shift+Tab and Escape cannot move it out. A common cause is a rich-text or code editor that uses Tab for indentation with no way to leave. Another is a field or button whose `blur` handler puts focus back on it a moment later (for example, a field that refocuses itself until its value is valid): Tab and Shift+Tab move focus, but it comes straight back.

## Who it affects

Keyboard-only and switch users are stuck. The only way out is to reload the page, losing anything they typed.

## WCAG and tier

[2.1.2 No Keyboard Trap](https://www.w3.org/WAI/WCAG22/Understanding/no-keyboard-trap.html): if focus can be moved to a component with the keyboard, it must be possible to move it away with the keyboard, using standard keys or a method the user is told about. The check presses real keys and observes where focus goes, so the tier is `violation`.

## How to fix

Let Tab and Shift+Tab leave. If the component needs Tab, provide an exit and tell users about it in visible text near the component, such as Escape then Tab:

```js
let leaving = false;
editor.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') leaving = true;
  else if (event.key === 'Tab' && !leaving) {
    event.preventDefault();
    insertIndent();
  }
});
editor.addEventListener('blur', () => (leaving = false));
```

Modal dialogs may keep focus inside, as long as Escape or a close button inside the dialog closes them.

## How it's detected

1. The Tab walk stops when a stop repeats. A repeat of the same element is followed for up to 20 presses first (media players and date inputs step through their own controls). The walk leaves at least 50 ms between presses, as a person would, so a page's deferred focus code has run before the next press. Each new stop is looked at again once that time has passed, before its focus indicator is measured: when a script has put focus back on an earlier stop, the walk ends there as a loop too. `detectCycle(sequence)` finds the loop.
2. If the loop covers fewer elements than the page has tabbable elements (`isStrictSubset`), the engine presses Shift+Tab up to loop size + 2 times, then Escape followed by Tab, and checks whether focus ever leaves the loop. Presses that leave focus on the same element (up to 20 in a row per element) are not counted against that limit. A press that seems to leave is looked at again 100 ms later: if a script has put focus back inside, it isn't a way out. When the press took focus out of the page (to the browser's own controls), only the element it left from taking focus straight back keeps it in; another element of the loop grabbing focus doesn't bring the keyboard back. A loop member that loses focus as Tab reaches it ([F55](focus-removed.md)) still holds the place Tab continues from, so it counts as inside.
3. If it never leaves, and the loop is not inside an open modal dialog (`dialog[open]`, `[aria-modal=true]`) that has a button, the engine looks for an exit the page tells users about. `parseAdvisedExitKeys` reads the page's visible text for key combinations with a modifier, such as "Press Ctrl+M to exit" (at most three; browser shortcuts such as Ctrl+W are never sent). It presses each one inside the loop, then Tab, and checks whether focus leaves. SC 2.1.2 allows a non-standard exit when users are advised of it, so an advised exit that works is not a trap. This matches W3C ACT rule [80af7b](https://www.w3.org/WAI/standards-guidelines/act/rules/80af7b/): instructions that name no key, or a key that does nothing, still fail.
4. If nothing gets focus out, it is a trap. The finding lists any advised keys that were tried.
5. If the loop holds a link or button named like help or exit instructions (whole words `help`, `how to`, `instruction(s)`, `keyboard`, `shortcut(s)`, `exit`, `leave` or `escape`, as in "Keyboard help"), the finding is `needs-review` with confidence 0.5 instead of `violation`. The page may tell users how to leave behind that control, and a scan can't read what it reveals. The question asks whether the help control, or other text on the page, tells keyboard users how to leave the loop.
6. These checks run as soon as Tab first loops, on the page as the loop left it. Then the walk goes on past the loop so the rest of the page is still checked (#196): it moves the place Tab continues from to just before the first tabbable element after the loop in page order that it hasn't reached yet, and presses Tab from there. While it moves, the page's `blur` handlers don't run, so a loop that pulls focus back can't pull it in again. Every later stop is checked as usual (focus visible, focus order, and so on). Checks that compare a stop with the one before it never treat the move as a Tab press. The walk goes on past one loop only. It doesn't go on in an overlay state, or when the whole loop is inside one open modal dialog, because the content behind a modal isn't meant to be reached while it is open.

## Limitations

- Focus inside cross-origin iframes can't be inspected; loops through iframes are not reported.
- Focus put back later than about 50 ms after a walk press, or 100 ms after an escape press, is not seen. W3C's definition of focusable allows about a second; the shorter windows keep scans fast.
- SC 2.1.2 asks for a way out, not for both directions. A loop that Tab can't leave but Shift+Tab can is not reported (W3C ACT 80af7b passes it too), though it is poor practice.
- Advised exits are found only in the page's visible text, and only as a modifier plus a key (Ctrl+M, Alt+Shift+Q, Ctrl+F6). Instructions in a tooltip, an image, or words such as "press the M key while holding Control" are not read. If your component documents an exit we miss, mark the finding as a false positive and tell us on the false-positive issue form.

## Examples

- Barrier: [`fixtures/site/keyboard/keyboard-trap.html`](../../../fixtures/site/keyboard/keyboard-trap.html)
- Needs review, exit explained only behind a help link in the loop: [`keyboard-trap-help-link.html`](../../../fixtures/site/keyboard/keyboard-trap-help-link.html)
- Barrier with an advised exit that does nothing: [`keyboard-trap-advised-exit-broken.html`](../../../fixtures/site/keyboard/keyboard-trap-advised-exit-broken.html)
- Barrier, and a link after it that hides focus, found because the walk goes on past the trap: [`keyboard-trap-then-hidden-focus.html`](../../../fixtures/site/keyboard/keyboard-trap-then-hidden-focus.html)
- Barrier, a field that refocuses itself on blur: [`keyboard-trap-refocus.html`](../../../fixtures/site/keyboard/keyboard-trap-refocus.html), and the same as the first control on the page: [`keyboard-trap-refocus-first.html`](../../../fixtures/site/keyboard/keyboard-trap-refocus-first.html)
- Correct pattern: [`fixtures/site/keyboard/keyboard-trap-ok.html`](../../../fixtures/site/keyboard/keyboard-trap-ok.html), advised Ctrl+M exit that works: [`keyboard-trap-advised-exit-ok.html`](../../../fixtures/site/keyboard/keyboard-trap-advised-exit-ok.html), modal that contains focus: [`modal-contained-ok.html`](../../../fixtures/site/keyboard/modal-contained-ok.html), a modal opened by a button that keeps focus inside while open and returns it on Escape: [`keyboard-trap-modal-ok.html`](../../../fixtures/site/keyboard/keyboard-trap-modal-ok.html), a field that checks itself on blur without taking focus back: [`keyboard-trap-refocus-ok.html`](../../../fixtures/site/keyboard/keyboard-trap-refocus-ok.html)
