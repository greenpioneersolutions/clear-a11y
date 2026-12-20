## 2026-10-31: ModalOk uses a document keydown listener

- **Decision:** The correct-pattern modal in `storybook-sample` registers its Escape/Tab handler on `document` in an effect instead of `onKeyDown` on the `role="dialog"` element.
- **Why:** jsx-a11y's `no-noninteractive-element-interactions` flags `onKeyDown` on `role="dialog"` although it is the APG pattern; a correct-pattern file must have zero findings. This is a known static-layer false positive (tier `likely`) worth revisiting in the rule map: dialogs could be exempted.
- **Alternatives:** Listing it as expected (it is not a barrier).
