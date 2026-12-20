## 2026-10-31: Packaging configured, not run; `nx build desktop` builds bundles only

- **Decision:** `electron-builder.yml` targets an unpacked `--dir` build; `desktop:package` passes `electronDist` (the fetched binary) so electron-builder does not download Electron. `pnpm nx build desktop` produces the three bundles, not an unpacked app (the slice's acceptance item), because packaging needs the Electron binary. Packaging was not run here.
- **Why:** Offline policy; no binary on this machine.
- **Open:** electron-builder with pnpm's symlinked workspace packages may need `node-linker=hoisted` or a deploy step (`pnpm deploy`) when packaging is first exercised in the release wave.
