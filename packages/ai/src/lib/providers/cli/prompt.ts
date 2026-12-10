/**
 * The single text prompt sent to a CLI. CLIs have no separate system channel we can rely on, so
 * the trusted instructions, the judge prompt (whose page data is already inside a delimited
 * block) and the answer format are joined in a fixed order. Page data never appears outside the
 * judge prompt's data block.
 */
export function cliPromptText(req: {
  system: string;
  prompt: string;
  jsonSchema?: object;
}): string {
  const parts = [req.system.trim(), req.prompt.trim()];
  if (req.jsonSchema) {
    parts.push(
      `Answer with exactly one JSON object that matches this JSON schema, and nothing else (no prose, no code fence):\n${JSON.stringify(req.jsonSchema)}`,
    );
  }
  return parts.join('\n\n');
}
