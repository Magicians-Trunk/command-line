import { expect, it, vi } from 'vite-plus/test';
import { printJson } from './json.ts';

it('prints a value as JSON, with a map as an object, and a new line at the end', () => {
  const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  try {
    printJson({ tags: new Map([['a', 1]]) });
    expect(out.mock.calls).toEqual([['{\n  "tags": {\n    "a": 1\n  }\n}\n']]);
  } finally {
    out.mockRestore();
  }
});
