import { contentWords, sharedWords, stem } from './title-words.js';

describe('title words', () => {
  it('stems common English endings so word forms compare equal', () => {
    expect(stem('clementines')).toBe('clementine');
    expect(stem('harvesting')).toBe('harvest');
    expect(stem('results')).toBe('result');
    expect(stem('boxes')).toBe('box');
    expect(stem('categories')).toBe('category');
    expect(stem('delivered')).toBe('deliver');
    expect(stem("beginner's")).toBe('beginner');
    expect(stem('glass')).toBe('glass');
    expect(stem('bus')).toBe('bus');
  });

  it('keeps content words and numbers, drops function words and site words', () => {
    expect(contentWords('Welcome to the Home Page of Northwind Gardens')).toEqual([
      'northwind',
      'garden',
    ]);
    expect(contentWords('Step 2: Your details')).toEqual(['step', '2', 'detail']);
    expect(contentWords('Ferns, ferns and more FERNS')).toEqual(['fern', 'more']);
  });

  it('finds the words two texts share', () => {
    expect(
      sharedWords('Clementine harvesting season', 'Clementines will be ready to harvest'),
    ).toEqual(['clementine', 'harvest']);
    expect(sharedWords('First title is incorrect', 'Clementines will be ready')).toEqual([]);
  });
});
