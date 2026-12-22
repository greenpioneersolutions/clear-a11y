// A scanned repo's Svelte config is untrusted code (preprocessors, a warningFilter that could hide
// accessibility warnings). Clear A11Y must never load it: if it ever does, this throws and the repo
// integration test fails.
globalThis.__clearA11yLoadedRepoSvelteConfig = true;
throw new Error("clear-a11y must never execute a scanned repo's svelte.config.js");
