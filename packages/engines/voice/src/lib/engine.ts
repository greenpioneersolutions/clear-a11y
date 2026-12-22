import { suggestName, type Engine, type PageContext } from '@clear-a11y/browser';
import type { Finding } from '@clear-a11y/core';
import { ambiguousNameRule, findAmbiguousGroups, spokenRoleOf } from '../rules/ambiguous-name.js';
import { hiddenFromNumbersRule } from '../rules/hidden-from-numbers.js';
import { detectNoMatch, noMatchRule, noMatchTier } from '../rules/no-match.js';
import {
  detectNoVisibleLabel,
  findNumberedSets,
  noVisibleLabelRule,
} from '../rules/no-visible-label.js';
import { classifyClickable, nonActionableMatchRule } from '../rules/non-actionable-match.js';
import { collectVoiceView } from './collect.js';
import { parseVoiceConfig } from './config.js';
import { ENGINE_NAME } from './engine-name.js';
import { quote, voiceFinding } from './findings.js';
import { numberFor } from './speech.js';
import type { VoiceControl } from './types.js';

export { ENGINE_NAME };

const describe = (c: { role: string; name: string }) => `${c.role} ${quote(c.name)}`;

/** How the finding says where the visible label is, for labels a field shows but isn't given. */
function labelWhere(c: VoiceControl, phrase: string): string {
  if (c.labelSource === 'nearby')
    return `The text ${quote(phrase)} sits where this ${c.role}'s label goes, but nothing connects it to the ${c.role} (it is not a <label>, and aria-labelledby doesn't point at it), and the ${c.role}'s accessible name is ${quote(c.name)}.`;
  if (c.labelSource === 'placeholder')
    return `This ${c.role} shows ${quote(phrase)} as its placeholder, but its accessible name is ${quote(c.name)}.`;
  return `The ${c.role} reads ${quote(phrase)} on screen, but its accessible name is ${quote(c.name)}.`;
}

/** The yes/no question for a voice/no-match finding a person must judge (see `noMatchTier`). */
function labelQuestion(c: VoiceControl, phrase: string): string {
  return c.labelSource === 'placeholder'
    ? `The placeholder ${quote(phrase)} is the only text this ${c.role} shows. Would a voice control user say "click ${phrase}" to reach it?`
    : `Other text near this ${c.role} could be its label too, or ${quote(phrase)} is not right next to it. Is ${quote(phrase)} the label people read for this ${c.role}?`;
}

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
        const tier = noMatchTier(c);
        const suggested = suggestName(r.phrase, c.name);
        const instead = r.reaches.length
          ? `it reaches ${r.reaches.length === 1 ? describe(r.reaches[0]!) : `${r.reaches.length} other controls`} instead`
          : 'nothing on the page answers to it';
        findings.push(
          voiceFinding(ctx, noMatchRule, {
            selector: c.selector,
            role: c.role,
            name: c.name,
            tier,
            confidence: tier === 'likely' ? (c.labelSource === 'nearby' ? 0.7 : 0.8) : 0.5,
            message: `${labelWhere(c, r.phrase)} A voice control user who says "click ${r.phrase}" does not reach it: ${instead}.`,
            fix:
              c.labelSource === 'nearby'
                ? `Connect the text to the field: make it a <label for="..."> and remove the aria-label, so the visible text becomes the name (or make the aria-label start with it). Suggested name: ${quote(suggested, 120)}.`
                : `${noMatchRule.fix} Suggested name: ${quote(suggested, 120)}.`,
            ...(tier === 'needs-review' ? { question: labelQuestion(c, r.phrase) } : {}),
            evidence: {
              axTree: `${describe(c)} (label from ${c.labelSource}: ${quote(c.visibleLabel)})`,
              announcement: `click ${r.phrase}`,
              data: {
                command: `click ${r.phrase}`,
                visibleLabel: c.visibleLabel,
                labelSource: c.labelSource,
                ...(c.labelSource === 'nearby' ? { labelAmbiguous: c.labelAmbiguous ?? true } : {}),
                ...(c.lang ? { lang: c.lang } : {}),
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
        const n = g.controls.length;
        const buttons = g.controls.filter((c) => spokenRoleOf(c.role) === 'button').length;
        const links = n - buttons;
        const linksText = links === 1 ? 'a link' : `${links} links`;
        const said = `click ${g.name}`;
        const message = g.sameRoleRepeats
          ? `${buttons} buttons${links ? ` and ${linksText}` : ''} are all named ${quote(g.name)}. A voice control user who says "${said}" gets ${n} numbered choices and has to work out which one acts on what they meant${links ? `; saying the control type ("${said} button") still leaves ${buttons}` : ''}; screen reader users listing buttons hear the same name ${buttons} times.`
          : `A button and ${linksText} are all named ${quote(g.name)}. A voice control user who says "${said}" gets ${n} numbered choices. Voice software that takes the control type with the name ("${said} button") reaches the button directly; software that matches the name alone shows numbers.`;
        const question = g.sameRoleRepeats
          ? `Can a voice control user tell these ${buttons} ${quote(g.name)} buttons apart without falling back to numbers?`
          : `Only one of these ${n} controls named ${quote(g.name)} is a button, so "${said} button" picks it out in voice software that accepts the control type. Can a voice control user tell the button and ${links === 1 ? 'the link' : 'the links'} apart without falling back to numbers?`;
        const listed = g.controls.slice(0, 20);
        findings.push(
          voiceFinding(ctx, ambiguousNameRule, {
            selector: g.first.selector,
            role: g.first.role,
            name: g.first.name,
            // Roles that differ give some voice software a way to tell the controls apart.
            confidence: g.sameRoleRepeats ? 0.5 : 0.3,
            message,
            question,
            evidence: {
              announcement: said,
              data: {
                command: said,
                count: n,
                controls: listed.map((c) => c.selector),
                // Parallel to `controls`, so the report can name each one by role. Names are page
                // text: consumers treat them as untrusted.
                matchedControls: listed.map((c) => ({
                  selector: c.selector,
                  role: c.role,
                  name: c.name.slice(0, 200),
                })),
                roleCounts: { button: buttons, link: links },
                sameRoleRepeats: g.sameRoleRepeats,
              },
            },
          }),
        );
      }

      // voice/no-visible-label (carousel and pager dots named by number are skipped)
      const dotSets = findNumberedSets(controls);
      for (const c of controls) {
        if (dotSets.has(c.selector) || !detectNoVisibleLabel(c)) continue;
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
