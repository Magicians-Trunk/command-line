import { quietOnClosedPipe } from '../output/output.ts';

/** A value as JSON can hold it: a map as an object. */
const plainValues = (_: string, value: unknown) =>
  value instanceof Map ? Object.fromEntries(value) : value;

/**
 * Prints a value as JSON, with a new line at the end. It says nothing when the program that reads
 * the output stops early.
 */
export function printJson(value: unknown): void {
  quietOnClosedPipe();
  process.stdout.write(`${JSON.stringify(value, plainValues, 2)}\n`);
}
