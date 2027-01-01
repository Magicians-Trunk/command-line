/**
 * A tool's `--version`: the version of the tool that runs. A release's bundled command line says
 * the commit that its build came from too, from the file `<tool>.release.json` beside it.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EXIT } from '../exit-codes/exit-codes.ts';
import type { ExitCode } from '../exit-codes/exit-codes.ts';
import type { Release } from '@magicians/config/release';

/** The name of the file that a release of `tool` keeps beside its command line, as `@magicians/config/release` writes it. */
const releaseFile = (tool: string) => `${tool}.release.json`;

/**
 * The version of the tool whose command line's code is in `dir`.
 *
 * @param tool - The tool's name.
 * @param dir - The folder of the module that asks: a release's `bin` folder, or a folder two below
 *   the package's `package.json`, such as `src/cli` or `dist/cli`.
 * @param packageName - The name of the tool's package, where it is not the tool's own, such as
 *   `@example/notes`.
 * @returns A release's version and commit, from the file beside its bundled command line, such as
 *   `1.2.3 (abc1234)`. Otherwise the version of the package named `packageName`. None when
 *   the folder is in neither.
 */
export function versionOf(tool: string, dir: string, packageName = tool): string | undefined {
  const release = join(dir, releaseFile(tool));
  if (existsSync(release)) {
    const { version, commit }: Release = JSON.parse(readFileSync(release, 'utf8'));
    return `${version} (${commit})`;
  }
  const manifest = join(dir, '..', '..', 'package.json');
  if (!existsSync(manifest)) {
    return undefined;
  }
  const held: { name?: string; version?: string } = JSON.parse(readFileSync(manifest, 'utf8'));
  return held.name === packageName ? held.version : undefined;
}

/**
 * Prints the version of the tool whose command line's code is in `dir`, a line to itself, as
 * {@link versionOf} finds it. A command line in neither a release nor the package, such as a
 * release's file copied out of it, says so on stderr.
 *
 * @param tool - The tool's name.
 * @param dir - The folder of the module that asks, as for {@link versionOf}.
 * @param packageName - The name of the tool's package, where it is not the tool's own.
 * @returns The exit code: done when it printed the version, and failed when there is none.
 *
 * @example
 * ```ts
 * const tellVersion = () => tellVersionOf('notes', import.meta.dirname);
 * ```
 *
 * @example
 * A tool whose package has another name:
 * ```ts
 * const tellVersion = () => tellVersionOf('notes', import.meta.dirname, '@example/notes');
 * ```
 */
export function tellVersionOf(tool: string, dir: string, packageName = tool): ExitCode {
  const version = versionOf(tool, dir, packageName);
  if (version !== undefined) {
    process.stdout.write(`${version}\n`);
    return EXIT.done;
  }
  process.stderr.write(
    `This ${tool} is not in a release or a package, so it has no version. A release keeps ${releaseFile(tool)} next to its command line.\n`,
  );
  return EXIT.failed;
}
