/** A value as JSON can hold it: a map as an object. */
const plainValues = (_: string, value: unknown) =>
  value instanceof Map ? Object.fromEntries(value) : value;

/** Prints a value as JSON, with a new line at the end. */
export function printJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, plainValues, 2)}\n`);
}
