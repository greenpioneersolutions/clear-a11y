import type { VoiceControl } from '../lib/types.js';
import { ambiguousNameRule, findAmbiguousGroups } from './ambiguous-name.js';

const c = (selector: string, name: string, role = 'button'): VoiceControl => ({
  selector,
  name,
  role,
  visibleLabel: name,
  labelSource: 'content',
  tag: 'button',
});

describe('voice/ambiguous-name', () => {
  it('has rule metadata', () => {
    expect(ambiguousNameRule.id).toBe('voice/ambiguous-name');
    expect(ambiguousNameRule.tier).toBe('needs-review');
  });

  it('groups buttons with the same name, in document order', () => {
    const groups = findAmbiguousGroups([
      c('#1', 'Edit'),
      c('#2', 'Delete'),
      c('#3', 'edit!'),
      c('#4', 'Edit'),
    ]);
    expect(groups).toEqual([
      { name: 'Edit', controls: [c('#1', 'Edit'), c('#3', 'edit!'), c('#4', 'Edit')] },
    ]);
  });

  it('does not group links, radios, distinct names or one-letter names', () => {
    expect(
      findAmbiguousGroups([
        c('#a', 'Read more', 'link'),
        c('#b', 'Read more', 'link'),
        c('#c', 'Yes', 'radio'),
        c('#d', 'Yes', 'radio'),
        c('#e', 'Edit home address'),
        c('#f', 'Edit work address'),
        c('#g', '+'),
        c('#h', '+'),
      ]),
    ).toEqual([]);
  });
});
