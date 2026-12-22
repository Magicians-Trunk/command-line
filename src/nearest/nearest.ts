/**
 * The value of `record` under `name`, or none: it reads only an own key, never a name that every
 * object inherits, such as `toString`.
 */
export const ownValue = <T>(record: Readonly<Record<string, T>>, name: string): T | undefined =>
  Object.hasOwn(record, name) ? record[name] : undefined;

/** How many single-letter changes turn `a` into `b`: names of commands and options, all ASCII. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (const [i, letter] of a.split('').entries()) {
    const next = [i + 1];
    for (const [j, other] of b.split('').entries()) {
      next.push(Math.min(row[j + 1]! + 1, next[j]! + 1, row[j]! + (letter === other ? 0 : 1)));
    }
    row = next;
  }
  return row[b.length]!;
}

/** The letters of `given` for each change of a letter that still finds a name: a third. */
const lettersPerChange = 3;

/**
 * The one of `names` nearest to `given`, or none when nothing is near. It is the one that starts with
 * `given`, when there is only one and `given` has two letters or more. Otherwise, it is the one that
 * the fewest changes of a letter turn `given` into. The most changes are two, or a third of its
 * letters when that is more.
 */
export function nearest(given: string, names: readonly string[]): string | undefined {
  const starts = names.filter((name) => name.startsWith(given) && given.length > 1);
  if (starts.length === 1) {
    return starts[0];
  }
  const most = Math.max(2, Math.floor(given.replace(/^-+/, '').length / lettersPerChange));
  const near = names
    .map((name) => ({ name, far: distance(given, name) }))
    .filter(({ far }) => far <= most)
    .toSorted((a, b) => a.far - b.far);
  return near[0]?.name;
}

/**
 * The sentence that names the one of `names` nearest to `given`, to go after what is wrong, or
 * nothing when none is near. `kind` is what the names are, such as `option`.
 */
export function nearestSentence(kind: string, given: string, names: readonly string[]): string {
  const near = nearest(given, names);
  return near === undefined ? '' : ` The nearest ${kind} is ${near}.`;
}
