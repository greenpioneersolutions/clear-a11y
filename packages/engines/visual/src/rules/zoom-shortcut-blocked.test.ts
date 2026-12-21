import {
  detectZoomShortcutBlocked,
  ZOOM_SHORTCUT_QUESTION,
  zoomShortcutBlockedRule,
} from './zoom-shortcut-blocked.js';

describe('visual/zoom-shortcut-blocked', () => {
  it('has rule metadata', () => {
    expect(zoomShortcutBlockedRule.id).toBe('visual/zoom-shortcut-blocked');
    expect(zoomShortcutBlockedRule.wcag).toEqual(['1.4.4']);
    expect(zoomShortcutBlockedRule.tier).toBe('needs-review');
  });

  it('reports cancelled zoom-in keys', () => {
    expect(
      detectZoomShortcutBlocked({
        blockedKeys: ['Ctrl+=', 'Cmd+=', 'Ctrl+='],
        wheelBlocked: false,
      }),
    ).toEqual({ blocked: ['Ctrl+=', 'Cmd+='] });
  });

  it('reports a cancelled Ctrl + wheel (pinch zoom)', () => {
    expect(detectZoomShortcutBlocked({ blockedKeys: [], wheelBlocked: true })).toEqual({
      blocked: ['Ctrl+wheel'],
    });
  });

  it('does not flag a page that leaves the shortcuts to the browser', () => {
    expect(detectZoomShortcutBlocked({ blockedKeys: [], wheelBlocked: false })).toBeUndefined();
  });

  it('asks a yes/no question that ends with a question mark', () => {
    expect(ZOOM_SHORTCUT_QUESTION.trim().endsWith('?')).toBe(true);
  });
});
