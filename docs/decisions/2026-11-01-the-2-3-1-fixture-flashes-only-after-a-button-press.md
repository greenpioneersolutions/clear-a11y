## 2026-11-01: The 2.3.1 fixture flashes only after a button press

- **Decision:** `wcag/2-3-1-three-flashes.html` starts its ~6 Hz red/white flash only when "Play the sale animation" is pressed, with a warning comment in the page and the fixtures README.
- **Why:** Contributors open fixture pages in a browser; a page that flashes on load is a real photosensitivity risk. The barrier is still a 2.3.1 failure (content that flashes when played).
- **Alternatives:** Flashing on load (risky); a fixture without a real flash (would not test a future flash analyser).
