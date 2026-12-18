import { describe, expect, it } from 'vite-plus/test';
import { nearest } from './nearest.ts';

describe('the nearest name', () => {
  it('is the one name that starts with the given name', () => {
    expect(nearest('mov', ['move', 'merge'])).toBe('move');
  });

  it('is the closest name by changed letters for one letter alone, or none', () => {
    expect(nearest('m', ['n', 'merge'])).toBe('n');
    expect(nearest('zzzzzz', ['move'])).toBeUndefined();
  });

  it('is the closest of the names that are near', () => {
    expect(nearest('movx', ['mode', 'moves', 'move'])).toBe('move');
  });

  it('is not a name that starts with the given name when there are two', () => {
    expect(nearest('me', ['merged', 'mew'])).toBe('mew');
  });
});
