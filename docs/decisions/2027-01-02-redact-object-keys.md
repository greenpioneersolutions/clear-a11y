## 2027-01-02: Redaction covers object keys, Maps, Sets, errors and class instances

- **Decision:** Core's deep redaction (`createRedactionSet(...).redactDeep`, ADR 0036 section 4) redacts object keys as well as values. Keys that become the same after redaction are all kept, in their original order: a key redaction didn't change keeps its name, and each redacted key takes the first free name of `[redacted]`, `[redacted]#2`, `[redacted]#3`, and so on. Other objects are handled by type:
  - **Map:** a new Map, keys and values walked; string keys are kept apart the same way as object keys.
  - **Set:** a new Set, values walked; strings that become the same are kept apart, so the Set keeps its size.
  - **Date:** copied. It holds a number, never text.
  - **Binary data** (ArrayBuffer, Buffer, typed arrays, DataView): left unchanged. Nothing in a scan decodes it as text, screenshots are masked when they are taken, and rewriting bytes would corrupt an image without proving the value is gone.
  - **RegExp:** left unchanged unless its text holds a value; then it becomes the redacted text (`/[redacted]/i`), since a rewritten pattern could fail to compile or match something else.
  - **Error:** copied with the same prototype, with `name`, `message`, `stack` and `cause` redacted (they aren't enumerable, and V8 makes `stack` an accessor).
  - **Boxed primitives:** become their primitive, redacted.
  - **Any other class instance:** becomes plain data, its `toJSON()` result when it has one (a URL becomes its redacted `href`), otherwise its own enumerable properties. Findings and the scan result are JSON data, so this is what `JSON.stringify` would write anyway.
  - **Cycles and shared objects:** each object maps to one copy (a `WeakMap`), so a cycle stays a cycle and the walk ends.
- **Why:** The #586 security review found that `redactDeep({ data: { [value]: 1 } })` kept the value as a key, and that non-plain objects were passed through unchanged, so an Error or a class instance in log data could carry a value. One engine puts a page-keyed object in a finding today: engine-states' form-error check reports `data: { filled: action.fill }`, keyed by field selectors, which are built from the page's ids and classes.
- **Alternatives:** Drop keys that collide: rejected, it loses evidence silently. Replace colliding keys with an array of entries: rejected, it changes the shape of `data` for consumers. Leave class instances as they are: rejected, their properties would skip redaction. Serialise everything with `JSON.parse(JSON.stringify(...))` first: rejected, it throws on cycles and drops Maps, Sets and error messages, which the logger can receive.
