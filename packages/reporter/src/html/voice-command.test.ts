import { createFinding, type Evidence, type Finding } from '@clear-a11y/core';
import { renderFinding } from './finding.js';
import { MAX_LISTED, reachedHtml, suggestedNameOf, voiceCommandOf } from './voice-command.js';

function finding(
  ruleId: string,
  engine: string,
  evidence: Evidence,
  extra: Partial<Parameters<typeof createFinding>[0]> = {},
): Finding {
  return createFinding({
    ruleId,
    wcag: ['2.5.3'],
    tier: 'likely',
    confidence: 0.8,
    engine,
    page: { url: 'http://127.0.0.1:4173/voice/no-match.html' },
    target: { selector: '#offers', role: 'checkbox', name: 'Marketing consent' },
    message:
      'The checkbox reads "Email me offers", but its accessible name is "Marketing consent".',
    evidence,
    ...extra,
  });
}

const noMatch = (reaches: string[], more: Record<string, unknown> = {}) =>
  finding('voice/no-match', 'engine-voice', {
    announcement: 'click Email me offers',
    data: {
      command: 'click Email me offers',
      visibleLabel: 'Email me offers',
      accessibleName: 'Marketing consent',
      suggestedName: 'Email me offers',
      reaches,
      ...more,
    },
  });

describe('voiceCommandOf', () => {
  it('reads the command and the controls it reached from a voice/no-match finding', () => {
    expect(voiceCommandOf(noMatch(['#news']))).toEqual({
      said: 'click Email me offers',
      reaches: ['#news'],
    });
    expect(voiceCommandOf(noMatch([]))).toEqual({ said: 'click Email me offers', reaches: [] });
  });

  it('reads the role and name of each reached control when the evidence has them', () => {
    const news = { selector: '#news', role: 'link', name: 'Email me offers and news' };
    expect(voiceCommandOf(noMatch(['#news'], { reachedControls: [news] }))).toEqual({
      said: 'click Email me offers',
      reaches: ['#news'],
      reachedControls: [news],
    });
  });

  it('drops reached-control entries of the wrong shape, and keeps the ones it can read', () => {
    const f = noMatch(['#a', '#b', '#c'], {
      reachedControls: [
        'nope',
        null,
        { role: 'link', name: 'No selector' },
        { selector: '#a', role: 7, name: '' },
        { selector: '#b', role: 'button', name: 'Search tips' },
      ],
    });
    expect(voiceCommandOf(f)?.reachedControls).toEqual([
      { selector: '#a' },
      { selector: '#b', role: 'button', name: 'Search tips' },
    ]);
    expect(voiceCommandOf(noMatch(['#a'], { reachedControls: 'nope' }))).toEqual({
      said: 'click Email me offers',
      reaches: ['#a'],
    });
  });

  it('reads the matching controls from a voice/ambiguous-name finding', () => {
    const f = finding('voice/ambiguous-name', 'engine-voice', {
      announcement: 'click Delete',
      data: { command: 'click Delete', count: 3, controls: ['#d1', '#d2', '#d3'] },
    });
    expect(voiceCommandOf(f)).toEqual({
      said: 'click Delete',
      matches: { count: 3, selectors: ['#d1', '#d2', '#d3'] },
    });
  });

  it('falls back to the announcement when the data has no command', () => {
    const f = finding('voice/hidden-from-numbers', 'engine-voice', {
      announcement: 'show numbers',
      data: { axRole: 'generic' },
    });
    expect(voiceCommandOf(f)).toEqual({ said: 'show numbers' });
  });

  it('reads a finding the runner merged a voice rule into', () => {
    const f = finding('static/label-content-name-mismatch', 'engine-static', {
      announcement: 'click Search',
      data: {
        command: 'click Search',
        reaches: [],
        alsoReportedBy: ['at/label-in-name', 'voice/no-match'],
      },
    });
    expect(voiceCommandOf(f)).toEqual({ said: 'click Search', reaches: [] });
  });

  it('ignores findings no voice rule took part in', () => {
    const sr = finding('keyboard/skip-link-missing', 'engine-keyboard', {
      announcement: 'navigation, Main',
    });
    expect(voiceCommandOf(sr)).toBeUndefined();
    const merged = finding('static/label-content-name-mismatch', 'engine-static', {
      data: { alsoReportedBy: ['at/label-in-name'], suggestedName: 'Search products' },
    });
    expect(voiceCommandOf(merged)).toBeUndefined();
  });

  it('ignores a voice finding with no command, and data of the wrong shape', () => {
    const icon = finding('voice/no-visible-label', 'engine-voice', {
      data: { accessibleName: 'Settings', number: 4 },
    });
    expect(voiceCommandOf(icon)).toBeUndefined();
    const odd = finding('voice/no-match', 'engine-voice', {
      data: { command: 'click Go', reaches: [1, 2], controls: 'nope', count: 'many' },
    });
    expect(voiceCommandOf(odd)).toEqual({ said: 'click Go' });
  });
});

describe('reachedHtml', () => {
  it('says when nothing answers, and names one or several controls reached instead', () => {
    expect(reachedHtml({ said: 'click A', reaches: [] })).toBe(
      'Nothing. No control on the page answers to this command.',
    );
    expect(reachedHtml({ said: 'click A', reaches: ['#news'] })).toBe(
      'Another control instead of this one: <code>#news</code>',
    );
    expect(reachedHtml({ said: 'click A', reaches: ['#a', '#b'] })).toBe(
      '2 other controls instead of this one:<ul class="voice-reached"><li><code>#a</code></li><li><code>#b</code></li></ul>',
    );
  });

  it('names reached controls by role and accessible name', () => {
    const reachedControls = [
      { selector: '#news', role: 'link', name: 'Email me offers and news' },
      { selector: '#tips', role: 'button', name: 'Search tips' },
    ];
    expect(
      reachedHtml({ said: 'click A', reaches: ['#news'], reachedControls: reachedControls }),
    ).toBe(
      'Another control instead of this one: link “Email me offers and news” <code>#news</code>',
    );
    expect(reachedHtml({ said: 'click A', reaches: ['#news', '#tips'], reachedControls })).toBe(
      '2 other controls instead of this one:<ul class="voice-reached"><li>link “Email me offers and news” <code>#news</code></li><li>button “Search tips” <code>#tips</code></li></ul>',
    );
  });

  it('falls back to the selector for a control with no role or name in the evidence', () => {
    const html = reachedHtml({
      said: 'click A',
      reaches: ['#a', '#b', '#c'],
      reachedControls: [
        { selector: '#a', role: 'link' },
        { selector: '#b', name: 'Help' },
      ],
    });
    expect(html).toBe(
      '3 other controls instead of this one:<ul class="voice-reached"><li><code>#a</code></li><li><code>#b</code></li><li><code>#c</code></li></ul>',
    );
  });

  it('lists at most MAX_LISTED selectors and counts the rest', () => {
    const many = Array.from({ length: MAX_LISTED + 3 }, (_, i) => `#c${i}`);
    const html = reachedHtml({ said: 'click A', reaches: many }) as string;
    expect(html.match(/<code>/g)).toHaveLength(MAX_LISTED);
    expect(html).toContain('<li>and 3 more</li>');
  });

  it('counts every control with the same name, even past the listed ones', () => {
    const html = reachedHtml({
      said: 'click Delete',
      matches: { count: 25, selectors: Array.from({ length: 20 }, (_, i) => `#d${i}`) },
    }) as string;
    expect(html).toMatch(/^25 controls with the same name/);
    expect(html).toContain('<li>and 15 more</li>');
  });

  it('says nothing when the evidence does not say what was reached', () => {
    expect(reachedHtml({ said: 'show numbers' })).toBeUndefined();
  });
});

describe('suggestedNameOf', () => {
  it('reads evidence.data.suggestedName from any engine', () => {
    expect(suggestedNameOf(noMatch([]))).toBe('Email me offers');
    const at = finding('at/label-in-name', 'engine-at', {
      data: { suggestedName: 'Search products' },
    });
    expect(suggestedNameOf(at)).toBe('Search products');
    expect(suggestedNameOf(finding('at/label-in-name', 'engine-at', {}))).toBeUndefined();
  });
});

describe('renderFinding with voice evidence', () => {
  it('shows the spoken command, what it reached and the suggested name as facts', () => {
    const html = renderFinding({ finding: noMatch(['#news']), n: 1, rule: undefined });
    expect(html).toContain(
      '<div class="fact"><dt>Voice command</dt><dd>“click Email me offers”</dd></div>',
    );
    expect(html).toContain(
      '<dt>What it reached</dt><dd>Another control instead of this one: <code>#news</code></dd>',
    );
    expect(html).toContain('<dt>Suggested name</dt><dd>“Email me offers”</dd>');
    // The command is not mislabelled as something a screen reader said.
    expect(html).not.toContain('Screen reader announcement');
  });

  it('keeps a screen reader announcement that is not the voice command', () => {
    const f = finding('keyboard/skip-link-missing', 'engine-keyboard', {
      announcement: 'navigation, Main',
    });
    const html = renderFinding({ finding: f, n: 2, rule: undefined });
    expect(html).toContain('<summary>Screen reader announcement</summary>');
    expect(html).not.toContain('Voice command');
  });

  it('escapes page text in the command, the selectors and the suggested name', () => {
    const xss = '<script>alert(1)</script>';
    const f = finding('voice/no-match', 'engine-voice', {
      announcement: `click ${xss}`,
      data: { command: `click ${xss}`, reaches: [`#a"${xss}`, '#b'], suggestedName: xss },
    });
    const html = renderFinding({ finding: f, n: 3, rule: undefined });
    expect(html).not.toContain('<script>');
    expect(html).toContain('“click &lt;script&gt;alert(1)&lt;/script&gt;”');
    expect(html).toContain('<code>#a&quot;&lt;script&gt;alert(1)&lt;/script&gt;</code>');
  });

  it('escapes page text in the role and name of a reached control', () => {
    const xss = '<img src=x onerror=alert(1)>';
    const f = finding('voice/no-match', 'engine-voice', {
      announcement: 'click Email me offers',
      data: {
        command: 'click Email me offers',
        reaches: ['#news'],
        reachedControls: [{ selector: '#news', role: `link"${xss}`, name: `News ${xss}` }],
      },
    });
    const html = renderFinding({ finding: f, n: 4, rule: undefined });
    expect(html).not.toContain('<img');
    expect(html).toContain(
      'Another control instead of this one: link&quot;&lt;img src=x onerror=alert(1)&gt; “News &lt;img src=x onerror=alert(1)&gt;” <code>#news</code>',
    );
  });
});
