## 2026-12-04: Voice rules stay quiet on conventional icon names and links

- **Decision:** `voice/no-visible-label` skips icon buttons whose name contains a conventional word (Close, Menu, Search, Bold, Account...), and `voice/ambiguous-name` groups buttons only (links with the same name are `at/link-text-generic`'s job).
- **Why:** The correct-pattern pages must stay at zero noise. A voice user can guess "click Close" for an ×; they can't guess "Size guide" for a ruler icon. Repeated "Read more" links are already reported by `at/link-text-generic`, and two links to the same place with one name are fine.
