/**
 * Layout for the report app (RFC 0003). Every rule is scoped to the app's own classes or to
 * `html.ca-js`, which the script sets once it has run, so the report without JavaScript keeps
 * its plain single-column layout. Colours are the custom properties the reporter's STYLES
 * defines from COLORS.
 */
export const SHELL_CSS = `
html.ca-js nav.toc { display: none; }
html.ca-js #main > .wrap { max-width: 96rem; }
.ca-store { display: none !important; }
.ca-mount { display: contents; }
.ca-host button, .ca-host select, .ca-host input[type="text"] { min-height: 44px; }
.ca-host .choices label { min-height: 44px; }
.ca-host [aria-disabled="true"] { border-style: dashed; cursor: not-allowed; }
.ca-host [aria-disabled="true"]:hover { background: var(--bg); }
.ca-bar { display: flex; justify-content: flex-end; padding: 0.75rem 0 0; }
.ca-search-btn { display: inline-flex; align-items: center; gap: 0.75rem; }
.ca-host kbd { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.85em; padding: 0 0.35rem; border: 1px solid var(--border); border-radius: 4px; }
.ca-app { display: grid; gap: 1rem 2rem; grid-template-columns: minmax(0, 1fr); }
@media (min-width: 64rem) { .ca-app { grid-template-columns: 13rem minmax(0, 1fr); } }
.ca-side ul { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 0.25rem 0.75rem; }
@media (min-width: 64rem) { .ca-side ul { flex-direction: column; position: sticky; top: 1rem; } }
.ca-side a { display: flex; align-items: center; min-height: 44px; padding: 0.25rem 0.75rem; border-radius: 6px; border-left: 4px solid transparent; }
.ca-side a[aria-current="page"] { background: var(--surface); color: var(--text); font-weight: 700; border-left-color: var(--link); text-decoration: none; }
.ca-view { min-width: 0; }
.ca-view h2 { margin-top: 0.5rem; }
.ca-controls { display: flex; flex-wrap: wrap; gap: 0.75rem 2rem; align-items: end; margin: 0 0 1rem; }
.ca-controls fieldset { border: 0; margin: 0; padding: 0; min-width: 0; }
.ca-controls legend { font-weight: 600; padding: 0; margin-bottom: 0.25rem; }
.ca-seg { display: flex; flex-wrap: wrap; gap: 0 1.25rem; }
.ca-seg label { display: inline-flex; align-items: center; gap: 0.5rem; min-height: 44px; }
.ca-seg input { width: 1.25rem; height: 1.25rem; margin: 0; accent-color: var(--link); }
.ca-panes { display: grid; gap: 1.5rem; grid-template-columns: minmax(0, 1fr); }
@media (min-width: 48rem) {
  .ca-panes { grid-template-columns: minmax(15rem, 22rem) minmax(0, 1fr); }
  .ca-back { display: none; }
}
@media (max-width: 47.99rem) {
  .ca-panes[data-detail="true"] .ca-list, .ca-panes[data-detail="false"] .ca-detail { display: none; }
}
.ca-list h3, .ca-detail h3 { margin-top: 0; }
.ca-rows { list-style: none; margin: 0; padding: 0; }
.ca-row a { display: block; min-height: 44px; padding: 0.5rem 0.75rem; margin: 0 0 0.5rem; border: 1px solid var(--border); border-radius: 6px; text-decoration: none; color: var(--text); }
.ca-row a:hover .ca-row-title { text-decoration-thickness: 0.15em; }
.ca-row a[aria-current="true"] { background: var(--surface); border-left: 6px solid var(--link); }
.ca-row-title { display: block; color: var(--link); text-decoration: underline; text-underline-offset: 0.15em; font-weight: 600; }
.ca-meta { display: block; color: var(--muted); font-size: 0.9rem; }
.ca-ev-row { padding: 0.5rem 0.75rem; margin: 0 0 0.5rem; border: 1px solid var(--border); border-radius: 6px; }
.ca-ev-row a { display: inline-block; min-height: 24px; font-weight: 600; text-underline-offset: 0.15em; }
.ca-pager, .ca-stepper { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 1rem; margin: 0.75rem 0 1rem; }
.ca-pager p, .ca-stepper p { margin: 0; }
.ca-fix { border: 1px solid var(--border); border-radius: 6px; padding: 0.75rem 1rem; margin: 0 0 1rem; }
.ca-fix h4 { margin: 0 0 0.25rem; }
.ca-fix p { margin: 0.25rem 0; }
dialog.ca-palette { width: min(40rem, calc(100vw - 2rem)); max-height: min(40rem, calc(100vh - 4rem)); overflow: auto; padding: 1rem; color: var(--text); background: var(--bg); border: 2px solid var(--border); border-radius: 8px; }
dialog.ca-palette::backdrop { background: rgb(0 0 0 / 0.5); }
.ca-palette h2 { margin: 0 0 0.75rem; padding: 0; border: 0; font-size: 1.25rem; }
.ca-palette label { display: block; margin-bottom: 0.25rem; }
.ca-palette input { width: 100%; font: inherit; color: var(--text); background: var(--bg); padding: 0.4rem 0.6rem; border: 1px solid var(--border); border-radius: 4px; }
.ca-options { list-style: none; margin: 0.75rem 0 0; padding: 0; }
.ca-options [role="option"] { padding: 0.4rem 0.75rem; margin: 0 0 0.25rem; border: 2px solid transparent; border-radius: 6px; }
.ca-options [aria-selected="true"] { background: var(--surface); border-color: var(--focus); }
.ca-kind { font-size: 0.8rem; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: var(--muted); }
.ca-opt-title { font-weight: 600; }
.ca-palette-actions { display: flex; justify-content: flex-end; margin-top: 0.75rem; }
@media print {
  html.ca-js .ca-host { display: none !important; }
  html.ca-js .ca-store { display: block !important; }
}
`;
