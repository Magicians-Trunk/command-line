import { win32 } from 'node:path';

/**
 * The name of the command `command`, by its path in either form, without `.exe` and in small
 * letters, since the file systems of macOS and Windows ignore case.
 */
export const nameOf = (command: string) =>
  win32
    .basename(command)
    .replace(/\.exe$/i, '')
    .toLowerCase();
