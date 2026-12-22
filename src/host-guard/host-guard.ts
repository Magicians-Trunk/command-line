import { win32 } from 'node:path';
import { powershellCommands } from './powershell-script.ts';
import { shellWords, unixCommands, unixShells } from './unix-shell.ts';
import { windowsCommands, windowsShell } from './windows-shell.ts';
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
  'cmdkey',
  'sudo',
  'su',
  'doas',
  'pkexec',
  'runas',
  'osascript',
  'launchctl',
  'brew',
  'winget',
  'certutil',
]);

/** The Linux commands that change the trust store. With only `--help`, each one changes nothing. */
const linuxTrustStore = new Set(['update-ca-certificates', 'update-ca-trust', 'trust']);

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

/** Whether a command in a shell's script reaches the host's trust, or the guard can't read it. */
function scriptedReachesTrust(command: string[]): boolean {
  const words = unwrapped(command, nameOf);
  return words === undefined || shellWords.has(words[0]!) || reachesTrust(words);
}

/** Whether one of a shell's commands reaches the host's trust, or the guard can't read them. */
const shellReachesTrust = (commands: string[][] | undefined): boolean =>
  commands === undefined || commands.some(scriptedReachesTrust);

/** Whether the command `words` reaches the host's trust, or runs a script that the guard can't read. */
function reachesTrust([command = '', ...args]: string[]): boolean {
  const name = nameOf(command);
  if (powershellNames.has(name)) {
    return powershellReachesTrust(args);
  }
  if (unixShells.has(name)) {
    return shellReachesTrust(unixCommands(name, args));
  }
  if (name === windowsShell) {
    return shellReachesTrust(windowsCommands(args));
  }
  if (linuxTrustStore.has(name)) {
    return args.join(' ') !== '--help';
  }
  return trustCommands.has(name);
}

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

/**
 * The command `name args` as a refusal names it: its name and its first argument, up to a blank or an
 * equals sign. The rest can hold a password.
 */
const shownInRefusal = (name: string, [first]: string[]) =>
  first === undefined ? name : `${name} ${first.split(/[\s=]/, 1)[0]!}`;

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
 * runs more than the harmless commands. It refuses a shell whose script runs a host-trust command, or
 * whose script it can't read. It reads the command's name in any case, and looks through
 * each wrapper to the command that it runs. It refuses a wrapper with an option that it can't read.
 * Outside a guarded run, or for any other command, there is none.
 */
export function standIn(command: string, commandArgs: string[]): string | undefined {
  if (!tell) {
    return undefined;
  }
  const words = unwrapped([command, ...commandArgs], nameOf);
  if (words && !reachesTrust(words)) {
    return undefined;
  }
  const [ran = command, ...args] = words ?? [command, ...commandArgs];
  const name = nameOf(ran);
  const line = [name, ...args].join(' ');
  const version = versions.get(line);
  if (version !== undefined) {
    return version;
  }
  const changes = stubbed.find(([action]) => action.test(line))?.[1];
  if (changes === undefined) {
    refuseOnHost(shownInRefusal(name, args));
  }
  tell(`Left this host's ${changes} alone: ${line}`);
  return '';
}
