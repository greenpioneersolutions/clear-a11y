---
id: at/help-order-inconsistent
title: Help is in a different place on different pages
engine: runner
wcag: [3.2.6]
tier: likely
---

# Help is in a different place on different pages

**Rule:** `at/help-order-inconsistent` · **WCAG:** 3.2.6 · **Tier:** `likely` · **Engine:** `runner` (the site pass, which sees every page of a scan; it runs when engine-at runs)

## What it catches

A help mechanism that repeats on several pages of one scan, but is in a different place relative to the rest of the page on some of them:

```html
<!-- index.html: help in the header, before the main content -->
<header><a id="help-link" href="#help">Help and contact</a></header>
<main>…</main>

<!-- products.html: the same link, moved to the footer -->
<main>…</main>
<footer><a id="help-link" href="#help">Help and contact</a></footer>
```

The runner reads every link and button once per page (default state, first viewport), the page's language (`<html lang>`, or `<body lang>` when `<html>` has none), and the text in the page's repeated parts that could be a phone number. Help mechanisms are the ones [Understanding 3.2.6](https://www.w3.org/WAI/WCAG22/Understanding/consistent-help.html) lists, found by their name, address or number:

- contact details: phone (`tel:`) and email (`mailto:`) links, links and buttons named with a phone number, and phone numbers shown as text (see below);
- contact mechanisms and self-help: links and buttons whose name has a help word, or whose address is a help page.

**Help words in other languages.** The words come in English, German, French, Spanish, Italian, Dutch, Portuguese, Japanese, Arabic and Hebrew, the languages the repo's other word lists cover:

| Language   | Some of the words (names)                                                             | Some of the addresses                      |
| ---------- | ------------------------------------------------------------------------------------- | ------------------------------------------ |
| English    | help, contact, support, FAQ, frequently asked, chat, customer service, get in touch   | `/help`, `/contact-us`, `/support`, `/faq` |
| German     | Hilfe, Kontakt, Kundenservice, Kundendienst, Häufige Fragen                           | `/hilfe`, `/kontakt`                       |
| French     | Aide, Assistance, Contactez-nous, Nous contacter, Service client, Foire aux questions | `/aide`, `/contactez-nous`                 |
| Spanish    | Ayuda, Contacto, Contáctanos, Soporte, Atención al cliente, Preguntas frecuentes      | `/ayuda`, `/contacto`, `/soporte`          |
| Italian    | Aiuto, Assistenza, Supporto, Contatti, Servizio clienti, Domande frequenti            | `/aiuto`, `/contatti`, `/assistenza`       |
| Dutch      | Hulp, Klantenservice, Ondersteuning, Veelgestelde vragen                              | `/hulp`, `/klantenservice`                 |
| Portuguese | Ajuda, Contato, Contacto, Fale conosco, Suporte, Atendimento, Perguntas frequentes    | `/ajuda`, `/contato`, `/fale-conosco`      |
| Japanese   | ヘルプ, お問い合わせ, サポート, よくある質問, チャット                                | `/otoiawase`, `/inquiry`                   |
| Arabic     | مساعدة, اتصل بنا, الدعم, الأسئلة الشائعة, خدمة العملاء                                |                                            |
| Hebrew     | עזרה, צור קשר, תמיכה, שאלות נפוצות, שירות לקוחות                                      |                                            |

The full lists are in [`packages/runner/src/help-words.ts`](../../../packages/runner/src/help-words.ts). The page's `lang` picks the list: a page marked `lang="de"` uses the German words and the English ones (sites in every language use "FAQ", "Support" and "Chat"); a page with no `lang`, or a language without a list, uses every list. Keeping the lists apart matters because a help word in one language can be an ordinary word in another: "assistance" is French for support, but "Roadside assistance" on an English page is a product. Words match whole words, with case and accents ignored ("Haufige Fragen" matches "Häufige Fragen"); Japanese words, written without spaces, match anywhere in the name.

**Phone numbers shown as text.** Many sites put the phone number in the header or footer without a link. The runner reads text in the page's repeated parts, outside links and buttons, that has seven or more digits, and finds phone numbers in it in three shapes:

- international: "+" and 7 to 15 digits, with spaces, dots, dashes, slashes or parentheses between groups ("+49 30 1234567", "+44 (0)20 7946 0958", "+33 1 23 45 67 89");
- national, starting with the trunk prefix "0" or an area code in parentheses, 9 to 12 digits in at least two groups ("030 1234567", "01 23 45 67 89", "03-1234-5678", "(555) 123-4567");
- North American: groups of 3, 3 and 4 digits, or 1, 3, 3 and 4 starting with 1 ("555-123-4567", "1-800-555-0199").

Dates, years ("2020-2024"), postcodes, prices, tax and bank numbers don't have these shapes and are left out. A number shown as text and a `tel:` link to the same number are one help mechanism, so a number shown in the footer on one page and linked in the header on another has moved.

Only help in the repeated parts of a page counts: on a page with a `<main>` landmark, help before or after it; on a page without one, help inside a header, nav, footer or aside. A "contact us" link in an article is about that article.

After the last page, the help mechanisms two pages share are compared, by address (or by name, for buttons):

- **Different part of the page:** a mechanism that is only before the main content on one page and only after it on the other moved.
- **Different order:** mechanisms that appear once on each page, in the same part, must keep their relative order (Contact, then FAQ, then Chat).

Help added or left out on a page is allowed, as is help repeated in both the header and the footer. Pages are grouped by what they agree on, the largest group is the reference (on a tie, the group of the earliest page in scan order), and the finding goes on each other page, on the help mechanism that moved.

Scanning one page never fires this rule. Scan several pages (a list of URLs, or `--crawl`) to use it.

## Who it affects

People who need help, often people with cognitive or learning disabilities and older people, look for it where they found it before. If the help link is at the top of one page and at the bottom of the next, they may not find it at all.

## Tier

`likely`. The place is measured, but [Understanding 3.2.6 Consistent Help](https://www.w3.org/WAI/WCAG22/Understanding/consistent-help.html) allows a change the user starts, and a link that matches a help word may not be a help mechanism ("Contact lenses"). A phone number shown as text may be another kind of number with the same shape. A person confirms it. The rule is never a `violation`.

## Evidence

`evidence.data` has the `help` mechanism's name (for a phone number shown as text, the number as written), the kind of `difference` (`region` or `order`), where it is on this page and on the reference page (`where`, `referenceWhere`: `before-main`, `after-main`, or `page` on a page without a main landmark), the shared help mechanisms in each page's order (`order`, `referenceOrder`), the `referencePage` and how many pages agree with it (`pagesAgreeing`).

## How to fix

Put help in the same place on every page, from one shared header or footer component, and keep the help mechanisms in the same order:

```html
<header>
  <nav id="site-nav" aria-label="Main">…</nav>
  <p><a id="help-link" href="#help">Help and contact</a></p>
</header>
```

## Examples

- Barrier (a set of two pages; the finding is on the products page): [`fixtures/site/wcag/3-2-6-consistent-help/products.html`](../../../fixtures/site/wcag/3-2-6-consistent-help/products.html) and [`index.html`](../../../fixtures/site/wcag/3-2-6-consistent-help/index.html)
- Barrier in German (the finding is on the products page): [`fixtures/site/wcag/3-2-6-consistent-help-de/produkte.html`](../../../fixtures/site/wcag/3-2-6-consistent-help-de/produkte.html), a "Kontakt" link that moves from the footer to the header
- Barrier with a phone number shown as text, in French (the finding is on the products page): [`fixtures/site/wcag/3-2-6-consistent-help-fr/produits.html`](../../../fixtures/site/wcag/3-2-6-consistent-help-fr/produits.html)
- Correct pattern: [`fixtures/site/wcag/3-2-6-consistent-help-ok/index.html`](../../../fixtures/site/wcag/3-2-6-consistent-help-ok/index.html), the help link in the header on every page
- Correct pattern in German: [`fixtures/site/wcag/3-2-6-consistent-help-de-ok/index.html`](../../../fixtures/site/wcag/3-2-6-consistent-help-de-ok/index.html), the "Kontakt" link, the questions and the phone number in the footer, in the same order, on every page
