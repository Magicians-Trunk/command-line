import { win32 } from 'node:path';
import { powershellCommands } from './powershell-script.ts';
import { unwrapped } from './wrappers.ts';

/**
 * The host commands that reach the host's trust: its keychain and trust store, the administrator,
 * LaunchAgents, Homebrew, winget and Time Machine. A guarded run never runs them, whichever part of the
 * tool asks.
 */
const trustCommands = new Set([
  'security',
  'tmutil',
  'secret-tool',
  'sudo',
  'osascript',
  'launchctl',
  'brew',
  'winget',
  'certutil',
]);

/** The names that start PowerShell. */
const powershellNames = new Set(['powershell', 'pwsh']);

/**
 * The PowerShell commands a guarded run lets a script run: they read the host's ports and
 * processes, and change nothing. A guarded run refuses every other script, and every script it
 * can't read as a plain list of commands, so no word hidden in a script gets past it.
 */
const harmlessPowerShell = new Set([
  'get-nettcpconnection',
  'get-netudpendpoint',
  'get-process',
  'select-object',
  'foreach-object',
]);

/** Whether a PowerShell command line runs anything other than the harmless commands. */
function powershellReachesTrust(args: string[]): boolean {
  const commands = powershellCommands(args);
  return (
    commands === undefined || commands.some((name) => !harmlessPowerShell.has(name.toLowerCase()))
  );
}

/**
 * The name of the command `command`, by its path in either form, without `.exe` and in small
 * letters, since the file systems of macOS and Windows ignore case.
 */
const nameOf = (command: string) =>
  win32
    .basename(command)
    .replace(/\.exe$/i, '')
    .toLowerCase();

/** Whether `name args` reaches the host's trust. */
const reachesTrust = (name: string, args: string[]) =>
  trustCommands.has(name) || (powershellNames.has(name) && powershellReachesTrust(args));

/** The host-trust actions a guarded run answers as done without doing them, and what they change. */
const stubbed: [RegExp, string][] = [
  [/^security (add-trusted-cert|delete-certificate) /, 'trust store'],
  [/^tmutil addexclusion /, 'Time Machine settings'],
];

/** The version that a guarded run gives for each package manager, by the command line that asks it. */
const versions = new Map([
  ['brew --version', 'Homebrew (stand-in)'],
  ['winget --version', 'winget (stand-in)'],
]);

let tell: ((message: string) => void) | undefined;

/** A host-trust action a guarded run refused, so the run stops there. */
export class HostRefused extends Error {}

/**
 * Puts this process in the stand-ins' hands for good, so nothing that it runs reaches the host's
 * trust. `told` hears each action stubbed.
 */
export function guardHost(told: (message: string) => void): void {
  tell = told;
}

/** Whether this process runs with stand-ins. */
export const hostGuarded = (): boolean => tell !== undefined;

/** Refuses `what` in a guarded run. */
export function refuseOnHost(what: string): void {
  if (tell) {
    throw new HostRefused(`${what} would change this host, so this run stops here.`);
  }
}

/**
 * The stand-in's answer for `command`, in a guarded run: `brew --version`, `winget --version`,
 * trusting or removing a certificate, and keeping a folder out of Time Machine, which change
 * nothing. The stand-in refuses every other host-trust command, and every PowerShell script that
 * runs more than the harmless commands. It reads the command's name in any case, and looks through
 * each wrapper to the command that it runs. It refuses a wrapper with an option that it can't read.
 * Outside a guarded run, or for any other command, there is none.
 */
export function standIn(command: string, commandArgs: string[]): string | undefined {
  if (!tell) {
    return undefined;
  }
  const words = unwrapped([command, ...commandArgs], nameOf);
  const [ran, ...args] = words ?? [command, ...commandArgs];
  const name = ran === undefined ? '' : nameOf(ran);
  if (words && !reachesTrust(name, args)) {
    return undefined;
  }
  const line = [name, ...args].join(' ');
  const version = versions.get(line);
  if (version !== undefined) {
    return version;
  }
  const changes = stubbed.find(([action]) => action.test(line))?.[1];
  if (changes === undefined) {
    refuseOnHost(line);
  }
  tell(`Left this host's ${changes} alone: ${line}`);
  return '';
}
