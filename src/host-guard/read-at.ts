/** What `pattern`, a sticky pattern, matches in `text` at the place `at`, if anything. */
export function readAt(pattern: RegExp, text: string, at: number): string | undefined {
  pattern.lastIndex = at;
  return pattern.exec(text)?.[0];
}
