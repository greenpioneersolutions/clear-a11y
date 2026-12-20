## 2026-11-01: Clipping checks skip containers of endless animations

- **Decision:** engine-visual's clipping measurement (used by `text-spacing-clipped` and `text-resize-clipped`) skips overflow-clipping containers that hold a running animation lasting more than 5 s or forever.
- **Why:** A ticker or marquee clips its moving content by design, and the content's position changes between the before/after measurements, so the new ticker fixture produced two `violation` false positives (`#news-ticker`). The motion itself is reported by `visual/motion-without-pause`.
- **Alternatives:** Pausing animations before measuring (positions still differ from the base snapshot taken earlier; would hide clipping that exists with the animation off too, which the reduced-motion layout already measures).
