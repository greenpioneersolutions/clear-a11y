# GOV.UK Design System patterns (input purpose, 1.3.5)

- **Source:** the GOV.UK Design System, <https://design-system.service.gov.uk/> (repository <https://github.com/alphagov/govuk-design-system>)
- **Published issue list:** GOV.UK's guidance on which `autocomplete` token each field of its name, address, date of birth, email and phone patterns takes (links below). It is the only public answer key we know of, written by people, that maps form fields to tokens (#208).
- **Version:** the example pages as served by design-system.service.gov.uk on the retrieval date, built with GOV.UK Frontend 6.6.0 (the `--govuk-frontend-version` in the stylesheet). Their templates match `src/` at alphagov/govuk-design-system@`eab0d72f61b8372f19483fc48ae626f2645c8b9e` (2026-12-22).
- **License:** MIT for the code (the example pages' HTML and the stylesheets) and the Open Government Licence v3.0 for the content (the guidance quoted in `answer-key.json` and here). Crown Copyright (Government Digital Service). Both texts are in [LICENSE.md](LICENSE.md). Contains public sector information licensed under the Open Government Licence v3.0.
- **Retrieved:** 2026-12-22

## What is here

| Path | What it is |
|---|---|
| `site/patterns/names/default/index.html` | GOV.UK's "Names" example: one "Full name" field. From <https://design-system.service.gov.uk/patterns/names/default/>. |
| `site/patterns/addresses/multiple/index.html` | "Addresses", multiple text inputs: address lines 1 and 2, town or city, county, postcode. From <https://design-system.service.gov.uk/patterns/addresses/multiple/>. |
| `site/patterns/addresses/textarea/index.html` | "Addresses", one textarea. From <https://design-system.service.gov.uk/patterns/addresses/textarea/>. |
| `site/components/date-input/date-of-birth/index.html` | The date input asking for a date of birth (the "Dates" pattern uses the same markup; the token guidance is on the date input page). From <https://design-system.service.gov.uk/components/date-input/date-of-birth/>. |
| `site/patterns/email-addresses/default/index.html` | "Email addresses". From <https://design-system.service.gov.uk/patterns/email-addresses/default/>. |
| `site/patterns/phone-numbers/{default,international}/index.html` | "Phone numbers": a UK number, and an international number with a hint to include the country code. From <https://design-system.service.gov.uk/patterns/phone-numbers/default/> and `.../international/`. |
| `site/stylesheets/`, `site/patterns/addresses/multiple/address-wrapper-*.css` | The stylesheets the pages load (compiled GOV.UK Frontend and the Design System's example styles), at the same paths as on the live site. |
| `site/token-removed/<page>` | A copy of each page above with every `autocomplete` attribute removed (7 pages). |
| `site/token-wrong/<page>` | A copy of five of the pages with valid tokens that name the wrong purpose (5 pages). |
| `answer-key.json` | The token GOV.UK gives each field, with the guidance link and the sentence that says so. |
| `barriers.json` | Each barrier copy: the page it copies and the attributes it changes. |

## What was changed

- **GOV.UK's pages:** nothing. They are byte-for-byte as served, at the same paths as on the live site so their absolute links resolve. Only the stylesheets were copied with them. Everything else they link to is missing offline and is simply not loaded: the `application-example` script (none of these patterns needs JavaScript), favicons and the web manifest, and the GDS Transport font and GOV.UK crest the stylesheet refers to, which are not covered by either licence. Text falls back to the stylesheet's other fonts.
- **The barrier copies** differ from their GOV.UK page only in the `autocomplete` attribute of the fields `barriers.json` lists, nothing else (not even the title). `fixtures/scripts/external-expected.mjs` rebuilds every copy from its GOV.UK page and `barriers.json` and fails if a file differs, so the list is the exact record of what was changed.

| Copy | Change | Why it is wrong |
|---|---|---|
| `token-removed/*` (7 pages) | every `autocomplete` attribute removed | The field's purpose is no longer exposed in code (missing token). |
| `token-wrong/patterns/names/default` | Full name: `name` → `given-name` | The field asks for the full name; `given-name` is only the first name. |
| `token-wrong/patterns/addresses/multiple` | Town or city: `address-level2` → `postal-code`; Postcode: `postal-code` → `address-level2` | The two tokens are swapped. |
| `token-wrong/patterns/addresses/textarea` | `street-address` → `address-line1` | The textarea takes the whole address; `address-line1` is only its first line. |
| `token-wrong/components/date-input/date-of-birth` | Day: `bday-day` → `bday-month`; Month: `bday-month` → `bday-day` | The two tokens are swapped. |
| `token-wrong/patterns/phone-numbers/international` | `tel` → `tel-national` | The hint asks for the country code; `tel-national` is the number without it. |

The email and UK phone pages have no wrong-token copy: we found no other token that is clearly wrong for them and that a developer might plausibly use instead.

## The answer key

Each token comes from GOV.UK's published guidance, never from Clear A11Y output:

| Pattern | Fields and tokens | Guidance |
|---|---|---|
| Names | Full name: `name` | [Use the autocomplete attribute on name fields](https://design-system.service.gov.uk/patterns/names/#use-the-autocomplete-attribute-on-name-fields): "If you are asking for a user's full name in a single field, set the autocomplete attribute to name." |
| Addresses, multiple inputs | `address-line1`, `address-line2`, `address-level2` (town or city), `postal-code`; county has none | [Use the autocomplete attribute on multiple address fields](https://design-system.service.gov.uk/patterns/addresses/#use-the-autocomplete-attribute-on-multiple-address-fields), which asks for a token on each field; the tokens are the ones in the pattern's published example. |
| Addresses, textarea | `street-address` | [Use the autocomplete attribute on a textarea](https://design-system.service.gov.uk/patterns/addresses/#use-the-autocomplete-attribute-on-a-textarea) |
| Date of birth | `bday-day`, `bday-month`, `bday-year` | [Use the autocomplete attribute for a date of birth](https://design-system.service.gov.uk/components/date-input/#use-the-autocomplete-attribute-for-a-date-of-birth) |
| Email addresses | `email` | [Help users to enter a valid email address](https://design-system.service.gov.uk/patterns/email-addresses/#help-users-to-enter-a-valid-email-address): "You should also set the autocomplete attribute to email." |
| Phone numbers | `tel` | [Use the autocomplete attribute](https://design-system.service.gov.uk/patterns/phone-numbers/#use-the-autocomplete-attribute) |

The generator checks that the answer key describes each GOV.UK page exactly: every field on the page is listed, and each listed field has that token on GOV.UK's page.

## How it becomes expected findings

- The 7 GOV.UK pages are **passing pages**: any 1.3.5 finding on them is noise.
- Each changed field on a barrier copy is **one expected 1.3.5 issue**, with the field's id as its selector (`#email`), so a finding has to be on that field to match. Its `kind` splits recall in the report: `missing` for a removed token, `wrong` for a valid token naming another purpose (`RECALL_KINDS` in `packages/core/src/expected.ts`). That gives 12 missing and 7 wrong.
- Every page's `scope` is 1.3.5 only. The guidance makes no claim about anything else, and the example pages are fragments without headings or landmarks, so findings on other criteria are counted as "outside the source's scope".
- GOV.UK's address example gives the county field no token. Under this answer key a 1.3.5 finding on `#address-county` counts as a false positive, as it would against GOV.UK's own markup.

Regenerate with `node fixtures/scripts/external-expected.mjs`.
