/** The exit codes of every command, by what went wrong, as `--help` documents them. */
export const EXIT = {
  done: 0,
  failed: 1,
  usage: 2,
  notFound: 3,
  denied: 4,
  conflict: 5,
  difference: 6,
  alreadyThere: 7,
} as const;

/** An exit code that a command can stop with. */
export type ExitCode = (typeof EXIT)[keyof typeof EXIT];

/** The stable name that `--json` gives each exit code in an error on stderr. */
export const EXIT_NAMES: Record<ExitCode, string> = {
  0: 'done',
  1: 'failed',
  2: 'usage_error',
  3: 'not_found',
  4: 'permission_denied',
  5: 'conflict',
  6: 'difference',
  7: 'already_exists',
};

/** What each exit code means, as a tool's own help lists them. */
export const EXIT_MEANINGS: Record<ExitCode, string> = {
  0: 'The command did all that you told it to do.',
  1: 'The command failed.',
  2: 'The command line is wrong.',
  3: 'A file, or a different thing that the command line names, is not there.',
  4: 'The system did not give permission to read or write a file.',
  5: 'Two versions changed the same thing.',
  6: 'A check found a difference.',
  7: 'A file, or a different thing that the command makes, is already there.',
};

/** Each exit code in a few words, as a command's own help gives them. */
export const SHORT_MEANINGS: Record<ExitCode, string> = {
  0: 'done',
  1: 'failed',
  2: 'usage error',
  3: 'not found',
  4: 'permission denied',
  5: 'conflict',
  6: 'difference found',
  7: 'already there',
};
