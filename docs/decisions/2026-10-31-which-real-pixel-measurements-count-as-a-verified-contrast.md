## 2026-10-31: Which real-pixel measurements count as a verified contrast pass

- **Decision:** engine-visual records a 1.4.3 pass only when the measurement would produce no finding (median and 10th percentile at or above the threshold), at least 20 glyph pixels were measured, and the screenshot covered the element's whole text box (long text that is only sampled from the top never counts).
- **Why:** A pass must settle the question for the whole element, or it would hide a real failure further down a long paragraph.
- **Alternatives:** Also requiring the worst pixel to pass (anti-aliasing on gradients would make passes rare without improving trust); recording passes for partial samples (unsafe).
