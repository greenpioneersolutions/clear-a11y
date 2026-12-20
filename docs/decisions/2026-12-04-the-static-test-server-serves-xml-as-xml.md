## 2026-12-04: The static test server serves `.xml` as XML

- **Decision:** `startStaticServer` in `@clear-a11y/browser` serves `.xml` as `application/xml`.
- **Why:** It served it as `application/octet-stream`, which Chromium treats as a download, so sitemap tests against local sites could not load `sitemap.xml`. Real sites serve sitemaps as XML.
- **Alternatives:** Fetching sitemaps outside the browser (bypasses its network rules).
