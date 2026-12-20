## 2026-12-04: The review highlight sits 10px outside the element

- **Decision:** The overlay outlines the element 10px outside its border box, and focus-path numbers are CSS generated content, not text.
- **Why:** The overlay dogfood scan showed that a 5px offset covered a typical `outline-offset: 2px` focus ring, which hid the very indicator a tester judges for 2.4.7, and that single-digit SVG text trips axe's contrast check.
