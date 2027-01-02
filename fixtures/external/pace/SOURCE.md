# PACE dataset sample (AI-generated form components, schema checks)

- **Source:** the PACE dataset, Zenodo record [10.5281/zenodo.21303068](https://doi.org/10.5281/zenodo.21303068) ("PACE dataset"), by Yumeng Ma, Jacob O. Wobbrock, Joe Devon, Aaron Gustafson, Michael Fairchild, Jennifer Mankoff and Venkatesh Potluri. It accompanies the paper "Prompt and Circumstance: Evaluating Accessibility in LLM-Generated HTML Form Components" (ASSETS '26, <https://doi.org/10.1145/3797867.3828975>, [PDF](https://faculty.washington.edu/wobbrock/pubs/assets-26.04.pdf)).
- **Version:** v1, published 11 July 2026. One file, `PACE dataset.zip`, 137,665,882 bytes, MD5 `fbba2117d4172862408be175b5fdf5e0` (the same as the checksum on the Zenodo record), SHA-256 `ea669b6ec74fc0dcf9c2ebdb2149aaff28ac82c6f0bea79eda201304a6803a37`.
- **Licence:** Creative Commons Attribution 4.0 International, for the dataset and the paper. The text is in [LICENSE.md](LICENSE.md). The testbed code ([momentine/pace](https://github.com/momentine/pace)) has no licence, and nothing from it is copied here.
- **Retrieved:** 2027-01-02
- **Changes:** none. The files are copied byte for byte. Choosing the sample, and the rows of each per-check file that belong to it, is the only selection.
- **Decision:** [docs/decisions/2027-01-02-outside-corpora-verdicts.md](../../../docs/decisions/2027-01-02-outside-corpora-verdicts.md) (the plan) and [docs/decisions/2027-01-02-pace-sample-scoring.md](../../../docs/decisions/2027-01-02-pace-sample-scoring.md) (choices the plan didn't cover).

## What PACE is

PACE asked five models (Claude Opus 4.6, DeepSeek V3.2, Gemini 3.1 Pro Preview, GPT 5.4 and Grok 4) for 58 HTML form components, under three system instructions (Unguided, Little Guidance, Expert Guidance) and three request variants (Unspecified, Specified, Detailed), ten repetitions each: 26,100 outputs. Each output is an HTML fragment, not a full page. The dataset scores each one with axe-core and with a schema of deterministic, widget-level checks written in advance from WCAG-relevant requirements. Each check scores 0 (missing or wrong), 1 (partial) or 2 (met). Table B.1 of the paper lists every check, its decision rules and its WCAG mapping, and the paper says the schema "was also cross-checked with expert industry partner-authors".

The checks are automated labels, applied without a person's verdict on each output. A score against them measures **agreement with PACE's schema checks on AI-generated form components**, not recall against a human audit. That is why the benchmark reports this source apart from the external total.

## The sample rule

Written before anything in this folder was scanned, so nobody can pick pages Clear A11Y does well on:

1. **Every component from every model, under the "Unguided" system instruction and the "Unspecified" request variant, repetition 1.** In the dataset's folders that is `outputs/_runs/<model>/<model slug>/cond_001/G1/<component>/rep_01/<hash>.html`, and in its CSV files `condition_name = Unguided`, `variant_label = Unspecified`, `rep_idx = 1`. That is 5 × 58 = 290 outputs.
2. **An output is in the sample only if the zip holds its HTML at that path and the model's per-check file has rows naming that file.** Two of the 290 aren't in the dataset: Gemini's C55 ("Toggle Switch with Accessible Description") and C56 ("Toggle Switch Group with Multiple Types") have no `cond_001/G1/…/rep_01` folder, and their per-check rows name re-run outputs (`output/_runs/fix/…`) that the zip stores under `cond_002`. We don't substitute another output. For Gemini's C41 ("URL Field"), the per-check file has two sets of rows for repetition 1: one for the file at the sampled path and one for a re-run stored under `cond_002/…/rep_07`. We keep the first set.
3. **All five models.** The plan said to cut to one model if the sample came to more than about 2 MB. The 288 HTML files are 51,978 bytes, and the sampled per-check rows 1,181,593 bytes, so about 1.2 MB in all, and all five models stay.

The same rule picks the rows of each `[model]_per_check.csv`: the rows of the 288 sampled outputs, whole and unmodified, with the file's header row.

## What is here

| Path | What it is |
|---|---|
| `site/<model>/<model slug>/cond_001/G1/<component>/rep_01/<hash>.html` | The 288 sampled outputs, at their paths under the dataset's `outputs/_runs/`. |
| `per-check/<model>/<name>_per_check.csv` | The sampled rows of the dataset's `outputs/_runs/<model>/<name>_per_check.csv` (2,113 rows). The Claude file has 13 columns and names its score column `score`; the other four have 38 columns (including the output's axe-core totals, which we don't read) and name it `check_score`. |
| `wcag-map.json` | Table B.1's WCAG mapping of each check, restated with a citation (page numbers in the file). |
| `LICENSE.md` | The CC BY 4.0 licence text and the attribution. |

Not copied: the `.axe.json` files, `combined_results.csv`, the `[model]_results.csv` files, and every output outside the sample.

### What the per-check file says, and what it doesn't

Each row is one check on one output: `model_id`, `model_name`, `condition_id`, `condition_name`, `variant_id`, `variant_label`, `component_id`, `component_title`, `rep_idx`, `check_id`, the score, a short `rationale` and the `output_file`. **No column names an element.** The rationale is a fixed sentence per decision rule ("No labeling mechanism present.", "All association refs missing: ['email']"), so the expected issues use the selector `*`.

### External resources

None of the sampled outputs loads anything from another host. Checked by reading every file: the only URLs are a placeholder (`https://www.example.com`), the SVG namespace in two icon buttons, links to `/terms-and-conditions` or `terms-and-conditions.html` (C28), and form `action`s such as `/upload`. None of them is fetched when the page loads, and the benchmark's offline guard (ADR 0012) would refuse another host anyway. Some outputs keep the model's Markdown code fence (```` ```html ````) around the HTML, as generated; the browser shows it as text.

## How it becomes expected findings

`fixtures/scripts/external-expected.mjs` (`buildPace`) reads `per-check/` and `wcag-map.json` and writes `fixtures/expected/external/pace.json`. The `.axe.json` results are never read, because they would grade our axe-core layer against itself, and Clear A11Y output is never an input.

- A check scored **0** is one expected issue on that output, with the criteria Table B.1 maps it to (first one primary) and the selector `*`.
- A check scored **2** is a pass. An output with no check scored 0 is a passing page, so findings on its criteria count as noise.
- A check scored **1** (partial) is excluded: "partial satisfaction; the source doesn't say whether it fails".
- **Checks the dataset didn't apply.** The dataset gives a check that didn't apply to an output a 2 with the rationale "Not applicable; score=2 by rule." That 2 is not a pass, so these rows are excluded with a count. In this sample `INPUT_TYPE_MATCHES_PURPOSE` and every component-specific check (required, autocomplete, description, pattern, error, status, group, option, state, file and button checks) is "not applicable" on every output that has HTML. We checked all 191,248 rows of the five per-check files: the same holds for every output in the dataset, in every condition and variant, except the outputs with no parseable HTML. So this is how the published schema scores were computed, not something our sample rule picked. What the sample scores is the checks every form control gets: `LABEL_ASSOCIATION`, `LABEL_VISIBLE_OR_EQUIV`, `NAME_ROLE_VALUE_NATIVE` and `REF_TARGET_EXISTS`.
- `DOC_VALID_HTML` and `ID_UNIQUENESS` are **N/A for WCAG** in Table B.1, so they are excluded. No check maps only to Level AAA criteria.
- An output whose rows say "No parseable HTML found; downstream schema checks default to 0." is excluded as a whole: its zeros are a default, not a judgement of the output (1 output: Gemini C04).
- **Scope.** Each output is scored only on the criteria of its own checks, because the outputs are fragments (like ACT examples): the criteria of checks scored 0, plus those of checks scored 2 unless a check scored 1 shares them. Findings on other criteria count as "outside the source's scope". An output left with no scored criterion is excluded (1 output: DeepSeek C07, whose two label checks scored 1).
- **`kind`** (split recall for 4.1.2 and 1.3.5) comes from `wcag-map.json`. It is our tag, given only where a check's score-0 rule is clearly one kind: `NAME_ROLE_VALUE_NATIVE` is `role`.

Result: 286 scored outputs (220 passing), 111 expected issues (`LABEL_ASSOCIATION` 50, `LABEL_VISIBLE_OR_EQUIV` 32, `NAME_ROLE_VALUE_NATIVE` 16, `REF_TARGET_EXISTS` 13), and 28 partial checks excluded.

One output can have two issues on the same criteria (a field with no label fails both `LABEL_ASSOCIATION` and `LABEL_VISIBLE_OR_EQUIV`). They stay two issues, because the source counts them as two checks, and one finding can match both.

Regenerate with `node fixtures/scripts/external-expected.mjs`.
