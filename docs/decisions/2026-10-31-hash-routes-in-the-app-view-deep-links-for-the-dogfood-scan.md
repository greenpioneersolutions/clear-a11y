## 2026-10-31: Hash routes in the app, ?view= deep links for the dogfood scan

- **Decision:** In-app navigation uses `#/<view>/<scanId>`; the router also accepts `?view=<view>&scan=<id>` when there is no hash. The dogfood scan uses the `?view=` form.
- **Why:** See "Engine issues found while dogfooding" below: engines reload between probes with `page.goto(url)`, which does not reload a page whose URL already matches including the fragment.
