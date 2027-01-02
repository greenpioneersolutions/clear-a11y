## 2027-01-02: Mishra et al. expert-audit rows: don't vendor them; revisit if the authors' captures can be redistributed

- **Status:** proposed (maintainer decision). Nothing here is in force until a maintainer accepts it (or picks another option) and changes this line.

- **What the source is** (checked 2 January 2027):
  - **Paper.** Mishra, Karthik, Bae and Yoon, "Agentic Web Accessibility Auditing: A Criterion-Specific Framework for Translating WCAG Requirements into Assessments", [arXiv 2609.09379](https://arxiv.org/abs/2609.09379), v2 of 10 September 2026, preprint. The abstract page lists **CC BY 4.0**. arXiv doesn't say whether an article's licence also covers its ancillary files ([arXiv ancillary files help](https://info.arxiv.org/help/ancillary_files.html)), and the files carry no licence of their own, so **whether CC BY 4.0 covers the released rows is not verified**. It very likely does, because they were submitted with the article.
  - **Where the labels come from.** The paper ([HTML](https://arxiv.org/html/2609.09379)) builds its records from "accessibility reports commissioned by the Library Accessibility Alliance for scholarly platforms", written by two vendors, Deque and Accessiblu. A positive means the report logged a finding for that page and criterion. A negative is _inferred_ when the report lists none, and the paper calls these "reference labels", not an exhaustive audit. 44 ACS Publications records were dropped "because the site had changed".
  - **What's released.** The [ancillary files](https://arxiv.org/src/2609.09379v2/anc) contain no HTML. Their [README](https://arxiv.org/src/2609.09379v2/anc/README.txt) says: "These artifacts exclude LAA reports, report prose, and captured webpages."
    - [`scored_rows.csv`](https://arxiv.org/src/2609.09379v2/anc/scored_rows.csv) has 250 rows (78 positive, 172 inferred negative), covering 24 pages on 11 platforms: ArXiv, BioOne Complete, Fulcrum, Google Scholar, MIT Press Direct, Manifold, OpenStax, PLOS One, Project MUSE, Semantic Scholar, and Taylor & Francis e-Books.
    - Each row gives `platform`, `page` (a name such as "Landing page" or "Subject results page (Business > Accounting and Finance)"), `criterion`, `positive`, `vendor`, `label_source` and the predictions of axe and each agent. There is **no URL** and no selector.
    - Positives by criterion: 1.3.1 ×17, 4.1.2 ×17, 1.1.1 ×8, 2.1.1 ×8, 2.4.3 ×7, 1.4.3 ×5, 2.4.4 ×4, 2.4.6 ×3, 2.1.2 ×2, 3.3.2 ×2, and one each for 1.3.2, 1.4.1, 1.4.11, 2.2.2 and 2.5.3.
  - **The captures exist but are withheld.** The paper says each page maps to "a self-contained HTML capture" at 1280 by 720, saved with SingleFile. [`snapshot_hashes.csv`](https://arxiv.org/src/2609.09379v2/anc/snapshot_hashes.csv) lists their file paths and SHA-256 hashes. The captured pages are the platforms' own content, so the authors' CC BY licence couldn't cover them even if they were released: the authors don't own the pages.

- **Options:**
  - **(a) Don't vendor or scan.** Cite the paper's numbers as literature (as #188, #189 and #193 already do) and don't score against the rows.
  - **(b) A separate opt-in live suite.** A maintainer writes an explicit target list of URLs, guessed from the platform and page names. The suite is never run in CI or by `bench:run` by default, and its numbers are reported separately and dated.
    - AGENTS.md allows crawling only with an explicit target list, so the list would be committed and reviewed.
    - We'd be guessing the URLs: "Subject results page" doesn't name one, so matching a row to a page is our judgment, not the source's.
    - The pages have changed since the audits (the paper itself dropped ACS for that reason). A live miss can't be told apart from a barrier the platform has fixed, and a live finding on an inferred negative can't be told apart from a new barrier.
    - Each run hits 11 publishers' production sites, and the score can't be rerun offline (AGENTS.md principle 5) or reproduced later (principle 4).
  - **(c) Ask the authors for the captures.** A maintainer may ask whether the 24 SingleFile captures can be shared. The SHA-256 list lets us check we got exactly the audited bytes.
    - We could redistribute them only if the platforms allow it, because the content is theirs.
    - Without that, the captures could give a maintainer a local score nobody else can rerun, which principle 4 rules out for published numbers.
    - "Sanitizing" them (stripping text and images) would change the pages and maybe the barriers the auditors logged.
  - **(d) Rebuild the barriers as seeded pages.** This isn't possible: the report prose is withheld, so the rows say _which_ criterion failed on a page, not _what_ failed.

- **Decision (proposed):** take **(a)** now. Record **(c)** as the trigger to revisit: if a maintainer chooses to ask, and the authors can share the captures together with permission to redistribute them, vendor them the ADR 0024 way. Take (b) only if a maintainer accepts its limits: results labelled "live, dated, not reproducible", and never merged into the external total or README.

- **Why:** ADR 0024 scores us against a source's own list of what's wrong, on pages we may redistribute and scan offline. The Mishra rows are a real expert-audit list (that's why the Top 25 tickets cite them), but the pages they describe aren't released, aren't named by URL, have since changed, and belong to third parties. A live suite would mostly measure how far each site has drifted since the audit, and the inferred negatives make false positives there meaningless. The CC BY 4.0 on the labels doesn't fix any of this, because it doesn't cover the sites' content.

- **Alternatives:** The options above, plus scanning the live pages in CI, which was rejected on 1 January ([decision](2027-01-01-external-expert-sources.md)) for needing the network and crawling sites nobody listed. Nobody outside the repository has been contacted for this decision.
