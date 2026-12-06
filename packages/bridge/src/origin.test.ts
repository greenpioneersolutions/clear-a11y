import { describe, expect, it } from 'vitest';
import { assertBindable, isAllowedExtensionOrigin, isLoopbackHost } from './origin.js';

const ID = 'abcdefghijklmnopabcdefghijklmnop';

describe('isAllowedExtensionOrigin', () => {
  it('accepts an allowed extension origin', () => {
    expect(isAllowedExtensionOrigin(`chrome-extension://${ID}`, [ID])).toBe(true);
  });
  it('rejects another extension id', () => {
    expect(isAllowedExtensionOrigin('chrome-extension://zzzz', [ID])).toBe(false);
  });
  it('rejects a web origin', () => {
    expect(isAllowedExtensionOrigin('https://evil.example', [ID])).toBe(false);
  });
  it('rejects a missing origin', () => {
    expect(isAllowedExtensionOrigin(undefined, [ID])).toBe(false);
  });
  it('requires an exact match (no trailing slash)', () => {
    expect(isAllowedExtensionOrigin(`chrome-extension://${ID}/`, [ID])).toBe(false);
  });
});

describe('isLoopbackHost', () => {
  it.each(['127.0.0.1', '127.1.2.3', '::1', 'localhost'])('accepts %s', (host) => {
    expect(isLoopbackHost(host)).toBe(true);
  });
  it.each(['0.0.0.0', '192.168.1.2'])('rejects %s', (host) => {
    expect(isLoopbackHost(host)).toBe(false);
  });
});

describe('assertBindable', () => {
  it('throws for a non-loopback host and names CLEAR_A11Y_CONTAINER', () => {
    expect(() => assertBindable('0.0.0.0', {})).toThrow(/CLEAR_A11Y_CONTAINER/);
  });
  it('allows a non-loopback host in the container', () => {
    expect(() => assertBindable('0.0.0.0', { CLEAR_A11Y_CONTAINER: '1' })).not.toThrow();
  });
  it('allows loopback', () => {
    expect(() => assertBindable('127.0.0.1', {})).not.toThrow();
  });
});
