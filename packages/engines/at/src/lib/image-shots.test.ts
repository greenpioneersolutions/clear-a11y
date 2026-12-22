import { createFinding, type Finding } from '@clear-a11y/core';
import { imageCropTargets, MAX_IMAGE_SCREENSHOTS } from './image-shots.js';

const page = { url: 'http://localhost/', state: 'default', viewport: 'desktop' };

const finding = (selector: string, ruleId = 'at/alt-text-suspicious', screenshot?: string) =>
  createFinding({
    ruleId,
    wcag: ['1.1.1'],
    tier: 'likely',
    confidence: 0.9,
    engine: 'engine-at',
    page,
    target: { selector, role: 'img' },
    message: 'The alt text "IMG_2041.jpg" is a file name, not a description.',
    evidence: screenshot ? { screenshot } : {},
  });

describe('imageCropTargets', () => {
  it('picks alt text findings without a crop, once per image', () => {
    const findings: Finding[] = [
      finding('#a'),
      finding('#b', 'at/link-text-generic'),
      finding('#c', 'at/alt-text-suspicious', 'memory:1'),
      finding('#a'),
      finding('#d'),
    ];
    expect(imageCropTargets(findings).map((f) => f.target.selector)).toEqual(['#a', '#d']);
  });

  it('crops five images at most per page view', () => {
    const many = Array.from({ length: 9 }, (_, i) => finding(`#img-${i}`));
    expect(imageCropTargets(many)).toHaveLength(MAX_IMAGE_SCREENSHOTS);
    expect(MAX_IMAGE_SCREENSHOTS).toBe(5);
  });
});
