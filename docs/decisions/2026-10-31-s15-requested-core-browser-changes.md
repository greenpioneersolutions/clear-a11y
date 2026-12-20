## Requested core/browser changes

- **core (optional):** add `.describe()` text to `ConfigSchema` fields (today they are JSDoc comments). The docs generator would then read descriptions from the schema itself (they appear in `z.toJSONSchema`) and `apps/docs/scripts/config-descriptions.ts` could shrink to the engine-owned loose sections. Not required: the current two-way drift check already keeps the table honest.
