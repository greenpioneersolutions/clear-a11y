import type { Engine } from '@clear-a11y/browser';
import type { ClearA11yConfig } from '@clear-a11y/core';
import { createKeyboardEngine } from '@clear-a11y/engine-keyboard';
import { createStaticEngine } from '@clear-a11y/engine-static';
import { createStatesEngine } from '@clear-a11y/engine-states';
import { createVisualEngine } from '@clear-a11y/engine-visual';
import { createAtEngine } from '@clear-a11y/engine-at';
import { createWidgetsEngine } from '@clear-a11y/engine-widgets';
import { createVoiceEngine } from '@clear-a11y/engine-voice';
import { createPdfEngine } from '@clear-a11y/engine-pdf';
import { createLazyOcrEngine } from './ocr.js';
import {
  createAiEngine,
  createPersonaEngine,
  createProvider,
  hasPersonaTasks,
  noneProvider,
  type AiProvider,
} from '@clear-a11y/ai';

/** What the engines of one scan share. */
export interface EngineShared {
  /**
   * The scan's AI provider: created on first use, then the same instance for every engine, so a
   * lockdown breach in one engine stops AI judging in all of them. Undefined when `ai.provider` is
   * "none" (nothing is created then).
   */
  provider(): AiProvider | undefined;
}

export interface EngineRegistration {
  /** Key in `config.engines` that toggles this engine (static, keyboard, states, visual, at, widgets, voice, pdf, ocr, ai, personas). */
  key: string;
  /** Extra condition on top of the toggle, e.g. AI judges only when a provider is configured. */
  enabled?(config: ClearA11yConfig): boolean;
  create(config: ClearA11yConfig, shared: EngineShared): Engine;
}

/** The engine registry: one line per engine. Engines never import each other; the runner wires them. */
export const ENGINE_REGISTRY: EngineRegistration[] = [
  { key: 'static', create: () => createStaticEngine() },
  { key: 'keyboard', create: () => createKeyboardEngine() },
  { key: 'states', create: () => createStatesEngine() },
  { key: 'visual', create: () => createVisualEngine() },
  { key: 'at', create: () => createAtEngine() },
  { key: 'widgets', create: () => createWidgetsEngine() },
  { key: 'voice', create: () => createVoiceEngine() },
  // PDF checks: opt-in (`engines.pdf` defaults to false) because they need veraPDF and Java.
  { key: 'pdf', create: () => createPdfEngine() },
  // OCR: opt-in (`engines.ocr` defaults to false) and an optional package, loaded on first use so
  // the default install doesn't carry tesseract.js (ADR 0037).
  { key: 'ocr', create: () => createLazyOcrEngine() },
  // AI judges: registered only when the user configured a provider. With the default `none`,
  // nothing is created and no page content can leave the machine.
  {
    key: 'ai',
    enabled: (config) => config.ai.provider !== 'none',
    create: (config, shared) => createAiEngine(config, shared.provider() ?? noneProvider),
  },
  // Persona agents: only when config.personas lists tasks. The deterministic planner needs no AI;
  // the AI planner gets a provider only when one is configured.
  {
    key: 'personas',
    enabled: (config) => hasPersonaTasks(config.personas),
    create: (config, shared) => createPersonaEngine(config, shared.provider()),
  },
];

/** Engines enabled by config (and, if given, limited to `only` keys). */
export function createEngines(
  config: ClearA11yConfig,
  only?: readonly string[],
  registry = ENGINE_REGISTRY,
): Engine[] {
  const toggles = config.engines as Record<string, boolean | undefined>;
  // At most one provider per call (= per scan), made only when an enabled engine asks for it.
  let provider: AiProvider | undefined;
  const shared: EngineShared = {
    provider: () => {
      if (config.ai.provider === 'none') return undefined;
      provider ??= createProvider(config.ai);
      return provider;
    },
  };
  return registry
    .filter((r) => (only?.length ? only.includes(r.key) : toggles[r.key] !== false))
    .filter((r) => r.enabled?.(config) ?? true)
    .map((r) => r.create(config, shared));
}

export const engineKeys = (registry = ENGINE_REGISTRY): string[] => registry.map((r) => r.key);
