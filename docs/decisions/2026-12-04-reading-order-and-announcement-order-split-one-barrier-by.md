## 2026-12-04: reading-order and announcement-order split one barrier by where it is

- **Decision:** CSS that reorders the children of a container is `at/reading-order` (several stops); CSS or `aria-labelledby` that reorders the pieces of one control's name is `at/announcement-order` (one announcement). reading-order skips containers that are controls with name pieces, so one barrier is one finding. `aria-labelledby` that combines a control with text outside it ("Remove" + "Desk lamp") is not checked: that order is a choice.
- **Why:** Zero noise on correct patterns, and one finding per barrier.
