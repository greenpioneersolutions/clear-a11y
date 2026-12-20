import { suggestName, type Engine, type PageContext } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import { findAmbiguousGroups, ambiguousNameRule } from '../rules/ambiguous-name.js';
import { hiddenFromNumbersRule } from '../rules/hidden-from-numbers.js';
import { detectNoMatch, noMatchRule } from '../rules/no-match.js';
import { detectNoVisibleLabel, noVisibleLabelRule } from '../rules/no-visible-label.js';
import { classifyClickable, nonActionableMatchRule } from '../rules/non-actionable-match.js';
import { collectVoiceView } from './collect.js';
import { parseVoiceConfig } from './config.js';
import { ENGINE_NAME } from './engine-name.js';
import { quote, voiceFinding } from './findings.js';
import { numberFor } from './speech.js';

export { ENGINE_NAME };

const describe = (c: { role: string; name: string }) => `${c.role} ${quote(c.name)}`;

/**
 * The rules that read the collected controls. `voice.maxControls` is a read cap: when it stops
 * the collection, each of these reports `cap` for the page view. The clickable rules
 * (non-actionable-match, hidden-from-numbers) read the clickables, which `maxClickables` samples
 * on purpose, so they stay covered.
 */
export const CONTROL_RULE_IDS: readonly string[] = [
  noMatchRule.id,
  ambiguousNameRule.id,
  noVisibleLabelRule.id,
];

/**
 * Voice control engine. It reads the page the way Dragon, Apple Voice Control and Windows Voice
 * Access do (the actionable nodes of the accessibility tree and their names), then simulates the
 * commands a voice user speaks: "click <the label they see>" for every visible control, and
 * "show numbers" for elements that act like controls. Read-only: it never clicks or types.
 */
export function createVoiceEngine(): Engine {
  return {
    name: ENGINE_NAME,
    mutatesPage: false,
    async run(ctx: PageContext): Promise<Finding[]> {
      const config = parseVoiceConfig(ctx.config.voice);
      const { controls, clickables, truncated } = await collectVoiceView(ctx.page, config);
      if (truncated) {
        for (const ruleId of CONTROL_RULE_IDS) ctx.reportIncomplete?.('cap', { ruleId });
      }
      const findings: Finding[] = [];
      const numbered = controls.length;

      // voice/no-match
      for (const c of controls) {
        const r = detectNoMatch(c, controls);
        if (!r) continue;
        const suggested = suggestName(r.phrase, c.name);
        const instead = r.reaches.length
          ? `it reaches ${r.reaches.length === 1 ? describe(r.reaches[0]!) : `${r.reaches.length} other controls`} instead`
          : 'nothing on the page answers to it';
        findings.push(
          voiceFinding(ctx, noMatchRule, {
            selector: c.selector,
            role: c.role,
            name: c.name,
            confidence: 0.8,
            message: `The ${c.role} reads ${quote(r.phrase)} on screen, but its accessible name is ${quote(c.name)}. A voice control user who says "click ${r.phrase}" does not reach it: ${instead}.`,
            fix: `${noMatchRule.fix} Suggested name: ${quote(suggested, 120)}.`,
            evidence: {
              axTree: `${describe(c)} (label from ${c.labelSource}: ${quote(c.visibleLabel)})`,
              announcement: `click ${r.phrase}`,
              data: {
                command: `click ${r.phrase}`,
                visibleLabel: c.visibleLabel,
                labelSource: c.labelSource,
                accessibleName: c.name,
                suggestedName: suggested,
                reaches: r.reaches.map((t) => t.selector),
                // Parallel to `reaches`, so the report can name each control instead of giving its
                // selector. Names are page text: consumers treat them as untrusted.
                reachedControls: r.reaches.map((t) => ({
                  selector: t.selector,
                  role: t.role,
                  name: t.name.slice(0, 200),
                })),
              },
            },
          }),
        );
      }

      // voice/ambiguous-name
      for (const g of findAmbiguousGroups(controls)) {
        const first = g.controls[0]!;
        const n = g.controls.length;
        findings.push(
          voiceFinding(ctx, ambiguousNameRule, {
            selector: first.selector,
            role: first.role,
            name: first.name,
            confidence: 0.5,
            message: `${n} buttons are all named ${quote(g.name)}. A voice control user who says "click ${g.name}" gets ${n} numbered choices and has to work out which one acts on what they meant; screen reader users listing buttons hear the same name ${n} times.`,
            question: `Can a voice control user tell these ${n} ${quote(g.name)} buttons apart without falling back to numbers?`,
            evidence: {
              announcement: `click ${g.name}`,
              data: {
                command: `click ${g.name}`,
                count: n,
                controls: g.controls.slice(0, 20).map((c) => c.selector),
              },
            },
          }),
        );
      }

      // voice/no-visible-label
      for (const c of controls) {
        if (!detectNoVisibleLabel(c)) continue;
        findings.push(
          voiceFinding(ctx, noVisibleLabelRule, {
            selector: c.selector,
            role: c.role,
            name: c.name,
            confidence: 0.5,
            message: `This ${c.role} shows only an icon. Its name is ${quote(c.name)}, but a voice control user can only see the icon, so they have to guess what to say, or say "show numbers" and pick number ${numberFor(c.selector, controls) ?? '?'} of ${numbered}.`,
            question: `Would a voice control user looking at this icon say ${quote(c.name)} (or words from it) without guessing?`,
            evidence: {
              axTree: describe(c),
              data: { accessibleName: c.name, number: numberFor(c.selector, controls) },
            },
          }),
        );
      }

      // voice/non-actionable-match and voice/hidden-from-numbers
      for (const k of clickables) {
        const kind = classifyClickable(k);
        if (!kind) continue;
        const how =
          k.ownListener || k.onclick ? 'reacts to clicks' : 'has a Tab stop and a pointer cursor';
        const exposedAs = k.ignored
          ? 'is hidden from the accessibility tree'
          : `is exposed as ${k.axRole === 'none' ? 'nothing' : `"${k.axRole}"`}, not as a control`;
        const evidence = {
          axTree: `${k.ignored ? 'ignored' : k.axRole}${k.name ? ` ${quote(k.name)}` : ''}`,
          data: {
            axRole: k.axRole,
            ownListener: k.ownListener,
            onclick: k.onclick,
            focusable: k.focusable,
            pointer: k.pointer,
            numberedControls: numbered,
          },
        };
        if (kind === 'non-actionable-match') {
          const text = k.visibleText.slice(0, 60);
          findings.push(
            voiceFinding(ctx, nonActionableMatchRule, {
              selector: k.selector,
              role: k.axRole,
              ...(k.name ? { name: k.name } : {}),
              confidence: k.ownListener || k.onclick ? 0.8 : 0.7,
              message: `This ${k.tag} reads ${quote(text)} and ${how}, but it ${exposedAs}. A voice control user who says "click ${text}" reaches no control, and "show numbers" gives it no number; screen readers announce it as text.`,
              evidence: { ...evidence, announcement: `click ${text}` },
            }),
          );
        } else {
          findings.push(
            voiceFinding(ctx, hiddenFromNumbersRule, {
              selector: k.selector,
              role: k.axRole,
              ...(k.name ? { name: k.name } : {}),
              confidence: k.ownListener || k.onclick ? 0.8 : 0.7,
              message: `This ${k.tag} ${how} but has no text and ${exposedAs}. "Show numbers" numbers the ${numbered} control(s) the accessibility tree exposes, and this one is not among them, so a voice control user cannot reach it except with a mouse grid.`,
              evidence: { ...evidence, announcement: 'show numbers' },
            }),
          );
        }
      }
      return findings;
    },
  };
}
