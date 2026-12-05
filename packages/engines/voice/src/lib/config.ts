import { z } from 'zod';

/** Options under `voice` in clear-a11y config. Unknown keys are ignored. */
export const VoiceConfigSchema = z.looseObject({
  /** At most this many controls are read from the accessibility tree per page state. */
  maxControls: z.number().int().positive().default(300),
  /** At most this many clickable-looking elements are checked per page state. */
  maxClickables: z.number().int().positive().default(60),
});
export type VoiceConfig = z.infer<typeof VoiceConfigSchema>;

export function parseVoiceConfig(section: unknown): VoiceConfig {
  return VoiceConfigSchema.parse(section ?? {});
}
