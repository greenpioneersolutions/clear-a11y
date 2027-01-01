## 2027-01-01: engine-static is axe-core only; IBM Equal Access is a benchmark comparison

**Decision:** AGENTS.md no longer says engine-static offers IBM Equal Access as an optional second opinion. No such code ever existed. IBM Equal Access appears only as an opt-in comparison adapter in the benchmark's non-text contrast suite (#194 lead 2, PR #533).

**Why:** The line described a feature that wasn't built, and agents read AGENTS.md as the technical contract. Building the wrapper would add IBM's checker (about 25 MB) to every install and overlap heavily with axe-core for little recall gain on our benchmarks.

**Alternatives:** Build the optional engine-static wrapper. Not chosen now; it can be proposed as a new rule-engine issue if a benchmark shows IBM finding issues our engines miss.
