## Notes for the coordinator

- `docs/repo-scanning.md` and `packages/repo/README.md` were not edited, to avoid conflicts with S10. After merge, add a short "Change sets" section pointing at `targetsForChanges`, `allTargets`, `changedFilesFromGit`, `limitResultToFiles` and `mergeScanResults` (documented in `docs/github-action.md`).
- When S10 lands: consider replacing the action's story scanning with S10's Storybook runtime layer plus `mapFindingsToSource`, so story findings get source locations in SARIF; and consider a `files` option on `scanRepo` instead of include + filter.
- Committing `apps/action/dist` for releases (wave 7) must also commit `dist/node_modules/playwright-core`.
