# @magicians/command-line

Runs the command line of a tool whose commands are [citty](https://github.com/unjs/citty) commands. It gives the tool its help, errors, exit codes and questions, by the [Command Line Interface Guidelines](https://clig.dev). It also holds the host guard, which keeps a run away from the host's trust. Use it in a package that has a command line. scriv-tools uses it.

## Install @magicians/command-line

Install the package from npm. citty and zod are its peer dependencies, so your app installs them too:

```
pnpm add @magicians/command-line citty zod
```

## Concepts

This page uses these terms:

* Tool - a program that has a command line, such as scriv-tools.
* Command - one thing that a tool does, such as `scriv-tools item find`. A citty definition describes it.
* Command group - a command that only holds other commands, such as `scriv-tools git`.
* Help group - commands that the help of a tool lists together, under one title.
* Hidden command - a command whose citty meta has `hidden: true`. The help lists it only with `--all`.
* Argument - a value that a command takes by its place, such as the name of a note.
* Option - a word that starts with `-`, such as `--json`. Some options take a value.
* Closed pipe - a pipe to a program that stopped before it read all of the output, such as `head -1`.
* Exit code - the number from 0 to 7 that a command gives when it stops.
* Bug - a fault in the code of a tool.
* Host guard - the switch that keeps a run away from the host's trust: its keychain, its trust store, the administrator, LaunchAgents, Homebrew, winget and Time Machine.
* Guarded run - a process in which a call turned the host guard on. It stays on until the process ends.
* Stand-in - the answer that a guarded run gives in place of a host command. It changes nothing.
* Wrapper - a command that runs the command in its arguments, such as `env` or `nohup`.

## Make a command line

1. Add `@magicians/command-line`, `citty` and `zod` to the dependencies of your package.
2. Write each command with `defineCommand`, from `@magicians/command-line/commands`. Its `run` gives back an exit code from `EXIT`, or nothing when the command did all that it was told to do. The lint of `@magicians/config` refuses citty's own `defineCommand`.
3. Describe the tool in a `Tool` (see: Parts of a tool).
4. Give the `Tool` and `process.argv.slice(2)` to `runCommandLine`.
5. Set `process.exitCode` to the exit code that `runCommandLine` gives back.

Each export of the package is a path of its own, such as `@magicians/command-line/run`. The [reference](https://magicianstrunk.org/command-line/reference/api) gives each export, from its TSDoc.

The file `notes.ts` is a whole tool with one command:

```
import { defineCommand } from '@magicians/command-line/commands';
import { EXIT } from '@magicians/command-line/exit-codes';
import { runCommandLine } from '@magicians/command-line/run';
import type { Tool } from '@magicians/command-line/tool';

class NoNoteError extends Error {}

const read = defineCommand({
  meta: { description: 'Print a note.' },
  args: {
    note: { type: 'positional', description: 'The name of the note.' },
  },
  run({ args }) {
    if (args.note !== 'Plans') {
      throw new NoNoteError(`There is no note ${args.note}.`);
    }
    process.stdout.write('Write the docs.\n');
  },
});

const notes: Tool = {
  name: 'notes',
  description: 'Read notes.',
  groups: [{ title: 'Read', commands: { read } }],
  examples: {
    'notes read': [['Print the note Plans.', 'notes read Plans']],
  },
  errors: [{ type: NoNoteError, exit: EXIT.notFound, about: ['note'] }],
  bugs: 'https://example.com/issues',
  tellVersion: () => void process.stdout.write('1.0.0\n'),
};

process.exitCode = await runCommandLine(notes, process.argv.slice(2));
```

The command `node notes.ts read Plans` prints the note. The command `node notes.ts read Trips` stops with exit code 3, because the tool has no such note. The command `node notes.ts raed Plans` stops with exit code 2, and the error names the nearest command, `read`.

## Parts of a tool

A `Tool` holds what the help and the errors say about the tool:

* Name - the word that starts its command line. The help and the errors use it.
* Description - what the tool does, in one sentence.
* Command - the tool's own command. A tool with no help groups is this one command, with its arguments, options and `run`. Its help is the help of that command, and gives each exit code in full. The `setup` and `cleanup` of the tool's command run around each command of the tool.
* Help groups - the commands, under their titles. The help lists the help groups in the order of the `Tool`, where the most used come first. A help group with `wholeNames` lists each command of its command groups by its whole name, such as `node add`. A hidden command group stays one line, unless `--all` lists each command in it.
* Examples - a list for each command, under its whole command line, such as `notes read`. An example says what it does, then gives the command line with no prompt. The examples under the name of the tool go in the help of the tool.
* Errors - the errors of the tool itself. Each one has a class and an exit code. It can also have the arguments and options that it is about. The first class in the list that fits an error sets its exit code.
* What to use instead - a sentence for each command or option that people try and the tool does not have, by its command line, such as `notes list` or `notes open --name`. The error about it gives that sentence.
* Bug address - where a person reports a bug in the tool. A tool can have none.
* Version - a function that prints the version. It gives back an exit code, or nothing when it printed the version. A tool with this function prints its version when the command line is only `--version`. The tool tells an error that the function throws as it tells the error of a command.

## How a command line behaves

* Help - `--help` and `-h` print help on stdout. The help of a tool gives its examples, its commands in help groups, and its exit codes. The help of a command gives what it does, its usage, examples, arguments, options and exit codes. The help of a command group lists its commands. A hidden command is in the help only with `--all`. Without it, the help names each hidden command in a line of its own, and says that `--all` lists it. A tool takes `--all` only when it hides a command.
* Errors - an error goes to stderr. It says what is wrong, and shows the arguments and options that it is about. Then it names the help to read. When a command starts a program by its name, and the program is not there, the error says that it is not installed or not on the PATH. For a program that the command starts by its path, the error names the path. Node gives the same error when the folder to start the program in is not there.
* Wrong command lines - an option that a command does not have, or a command that the tool does not have, stops the command line. The error names the nearest option or command, when one is near. When no option is near, and the word is not the name of an option, such as `-zebra`, the error says to write it as a value after an equals sign, such as `--option=-zebra`. An option of a command goes after the name of the command. An option takes its name in camel case and in kebab case, such as `--dueDate` and `--due-date`. An option with a list of values refuses a value that is not on the list, and names the values and the nearest one. An option that takes a value stops the command line when no value follows it. The option after it is never its value, so write such a value after an equals sign, such as `--to=--json`. A value that an option does not take stops it too, such as `--no-json=true`, or `-j5` where `-j` takes no value. So does a word that no argument takes. An argument that starts with `-`, such as `-5`, goes after `--`. A wrong option or word stops the command line before any setup runs.
* More words than arguments - a command that takes a list of words, or the options of another program after `--`, sets `takesMoreWords: true` beside its `args`. Its `run` reads each word in `args._`, and checks them itself.
* Absent arguments and options - the error names each one that the command needs and does not get. The error for a tool or a command group with no command shows its help.
* Input schemas - a command can have a zod schema of its whole input, as its `input`. The schema alone decides what the command requires, and which values it takes. `required` and `options` in its `args` decide nothing. The `run` of the command checks its input with `checkInput`, from `@magicians/command-line/input`. So the check comes after any `setup`. A value that the schema requires and does not get, and a value that it refuses, are a usage error, with exit code 2.
* Option names - an option cannot be named `__proto__`, since the parser drops its value. A command that has one stops as a bug in the tool, at its run and at `--help`.
* JSON - with `--json`, an error is one line of JSON on stderr, and shows no help. A command that prints JSON has a `json` option in its `args`, and prints its result with `printJson`, from `@magicians/command-line/json`. A command with no such option refuses `--json`. `--json=true` is the same as `--json`, and `--json=false` turns it off.
* Closed pipes - when stdout or stderr is a closed pipe, the command line says nothing about it. The command goes on to its end, so it finishes the files that it writes, and keeps its own exit code. The rest of its output goes nowhere. A command that has no end of its own has to stop itself. It can tell from the `error` event of `process.stdout`, such as with `process.stdout.once('error', stop)`. A command that stops on the failed write, such as in `pipeline`, has exit code 1, so write the files first. Each other error of the output, such as a full disk, still shows and fails, unless the program listens for it. `printJson` does the same in a program with no `runCommandLine`.
* Exit codes - each tool has the same eight, from 0 to 7. Each one has one meaning. The help of the tool says what each one means, and `EXIT` names them in code. `runCommandLine` gives back the exit code of the run, and sets no exit code of the process. Only the tool's bin sets it. With `--json`, the `error` field of an error names its exit code. When the system cannot read or write a file or a folder, the exit code can be 3, 4 or 7. A program that a command starts and that is not there gives 1. An error with no other exit code has 1.
* Bugs - a `TypeError`, `RangeError`, `ReferenceError` or `SyntaxError` is a bug, and so is a thrown value that is not an error. An error is not a bug when it fits a class in the tool's own list of errors that extends one of these four. `Error` or `TypeError` itself in the list does not change what is a bug. For a bug, the tool shows its stack trace, and stops with exit code 1. When the tool has a bug address, it says to report the bug there. With `--json`, the stack trace is the `message`, and the `hint` says where to report the bug.
* After `--` - nothing is an option. When `--` comes before the name of a command, the first word after it is the name.

## Refuse a value

A command throws an error for a value that it cannot use:

1. Throw a `UsageError`, from `@magicians/command-line/errors`.
2. Give it a message, and the keys in `args` of the arguments and options that it is about.

Its exit code is 2, unless you give a different one.

## Ask a question

1. Add `...noInput` and `...yes`, from `@magicians/command-line/questions`, to the `args` of the command. They are the `--no-input` and `--yes` options.
2. Before the command changes anything, give the question and the context of the command to `goAhead`.

On a yes, `goAhead` returns, and the command goes on. On a no, it throws a `NoYesError`, and the command changes nothing. The command stops with exit code 1. The error says that nothing changed, and how to go ahead.

`--yes` agrees, and nothing asks. `--yes` answers no question that takes a value. Without `--yes`, `goAhead` asks only when stdin and stderr are both a terminal. With `--no-input`, or with no terminal, the answer is no. A command that asks no yes or no question does not take `--yes`.

`goAhead` asks with `askedYes`. It writes the question to stderr, and reads the answer from stdin. The answers `y` and `yes` agree, in small or capital letters. Each other answer is no, and so are Ctrl+D and Ctrl+C.

`--no-input` never gives a value to an option named `input`.

To ask the person to pick one of a few options:

1. Before the first question, make the answers of the command run with `terminalAnswers`.
2. Give the question, two options or more, the input of the command and the answers to `askedChoice`. Put the option that changes nothing last, such as "Leave it".
3. After the last question, close the answers.

`askedChoice` returns the place of the option that the person picked, from 0. The answers read the lines of stdin through one reader for the whole run, so an answer that the person types ahead waits for its question. The reader opens at the first question, so a run that asks nothing reads nothing.

`askedChoice` writes the question to stderr, with each option after its number, from 1, and reads the number from stdin. An answer that names no option asks again. An empty answer, and Ctrl+D, pick the last option. Ctrl+C picks no option. It throws a `StoppedError`, which stops the command with exit code 1. The error says that nothing changed, so ask each question before the command changes anything. With `--no-input`, or with no terminal, it asks nothing, and picks the last option. `--yes` picks no option.

## Guard the host

A tool that runs host commands asks the host guard before each one, from `@magicians/command-line/host-guard`:

1. To turn the guard on, call `guardHost` with a function that hears each action left alone.
2. Before the tool runs a host command, give its name and arguments to `standIn`. When `standIn` gives back an answer, use it in place of the command's output, and run nothing.
3. Before the tool changes the host in another way, give what it does to `refuseOnHost`.

`hostGuarded` says whether the run is guarded. Outside a guarded run, `standIn` gives back nothing, and `refuseOnHost` refuses nothing. In a guarded run, the guard behaves as follows:

* Stand-ins - `brew --version` answers `Homebrew (stand-in)`, and `winget --version` answers `winget (stand-in)`. On a Mac, a trust or removal of a certificate with `security`, and a folder kept out of Time Machine, count as done and change nothing. The function given to `guardHost` hears each certificate and Time Machine action.
* Refusals - each other command on the guard's list throws a `HostRefused`, so the run stops there. The list holds the commands for the keychain, the trust store, the administrator, LaunchAgents, Homebrew, winget and Time Machine. On Linux, a command for the trust store with only `--help` has no stand-in, since it changes nothing. The message of a `HostRefused` says that the command would change this host. It names only the command and its first argument, up to a blank or an equals sign, since the rest can hold a password. An argument that starts with a slash, such as `/pass:example`, also ends at its colon. `refuseOnHost` throws the same error.
* Names - the guard reads the name of a command in any case, from its whole path, with or without `.exe`, such as `PowerShell.exe`.
* Wrappers - the guard looks through a wrapper to the command that it runs, such as `security` in `env security`. It answers the command as it answers that command on its own. It skips the wrapper's own options, assignments and operands, so `env kubectl get security` has no stand-in. The guard refuses a wrapper with an option that it does not know. It reads the names that Homebrew gives GNU's commands, such as `genv`, as the wrapper without the `g`. It refuses `xargs` when the command or a shell's script comes from stdin, as in `xargs env` and `xargs -I X sh -c X`.
* Shells - the guard reads the script that a shell gets as text, such as `sh -c 'security list'`, `cmd /c 'certutil -store'` and `env -S 'security list'`. It refuses the shell when one of the script's commands is on the list. It refuses each script that it cannot read as a plain list of commands, such as one with a variable or a redirection. It also refuses a shell that takes its script from a file or from stdin.
* PowerShell - a PowerShell command line passes only when its script runs nothing but five read-only commands for ports and processes. Its `ForEach-Object` takes only blocks, since `ForEach-Object Kill` calls a method. The guard refuses each other script, and each script that it cannot read as a plain list of commands.
* Other commands - a command that is not on the list has no stand-in, so the tool runs it.

## Link a tool on the PATH

A tool takes a `link` command from `@magicians/command-line/link`, so that a shell runs the tool by its name:

1. Give `linkCommandParts` the name of the tool. It gives back the command's help, its arguments and options, the schema of its input, and its run.
2. Define the command with `defineCommand`, from those parts. Its `run` checks the input with `checkInput`, and gives the checked input to the run of the parts.
3. Put the command in a help group of the tool.

`link` puts a link to the file of the command line that runs in a bin folder, under the name of the tool. The file can be in a release or in an installed package. The default folder is `.local/bin` in the home folder, and `--dir` names another. The command shows the link and its target, then asks with `goAhead`. It replaces a different file or link only with `--replace`, and never a folder. `--dry-run` changes nothing and prints what the command would do, `--json` prints the result as JSON, and `--quiet` prints only warnings and errors. When the folder is not on the PATH, it gives the line to add for zsh, bash, fish or another shell. `--remove` removes the link when it points at the tool, and with `--replace` removes a different file or link.

## Print the version of a release

`tellVersionOf`, from `@magicians/command-line/version`, prints the version of a tool, for the tool's `tellVersion`:

1. Give it the name of the tool.
2. Give it the folder of the module that calls it, `import.meta.dirname`.
3. If the package does not have the name of the tool, give it the name of the package, such as `@example/notes`.

A release keeps the file `<tool>.release.json` beside its bundled command line (see: @magicians/config, Release a command line). The function prints the version and the commit that the release came from, such as `1.2.3 (abc1234)`. Outside a release, it prints the version of the package. A command line in neither says so on stderr, and its exit code is 1.

## Develop @magicians/command-line

Run each check in the package folder. To lint the code, run this command:

```
vp run lint
```

To check the types, run this command:

```
vp run typecheck
```

To run the tests, run this command. The tests run made-up tools on the package, and need 100% coverage.

```
vp run test
```

To build the package, run this command:

```
vp run build
```

The build writes the JavaScript and the types of each export into `dist`. A copy of the package that pnpm installs from Git builds `dist` when it installs.

To find unused files, exports and dependencies, run this command:

```
vp run knip
```

To make the reference in the package, run `vp run docs:reference`. It writes the reference from the TSDoc of each export into `docs/reference/api`.

## License

Apache-2.0. See [LICENSE](https://github.com/Magicians-Trunk/command-line/blob/main/LICENSE).
