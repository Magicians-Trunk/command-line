import { describe, expect, it } from 'vite-plus/test';
import { powershellCommands } from './powershell-script.ts';

/** The commands of `script`, run as `powershell -NoProfile -NonInteractive -Command <script>`. */
const commandsOf = (script: string) =>
  powershellCommands(['-NoProfile', '-NonInteractive', '-Command', script]);

/** A check of who holds a port, as a tool runs it. */
const portHolder =
  'Get-NetTCPConnection -State Listen -LocalPort 443 -ErrorAction SilentlyContinue | ' +
  'Select-Object -First 1 | ForEach-Object { ' +
  '"$((Get-Process -Id $_.OwningProcess).ProcessName) (pid $($_.OwningProcess))" }';

describe('powershellCommands', () => {
  it('reads each command of a plain script, in blocks, parentheses and strings too', () => {
    expect(commandsOf(portHolder)).toEqual([
      'Get-NetTCPConnection',
      'Select-Object',
      'ForEach-Object',
      'Get-Process',
    ]);
  });

  it('reads statements on their own lines or after semicolons, and values on their own', () => {
    expect(commandsOf("Get-Process;\r\n Get-Date 'it''s' ; $(Get-Host).Name\n$x;")).toEqual([
      'Get-Process',
      'Get-Date',
      'Get-Host',
    ]);
    expect(commandsOf('')).toEqual([]);
  });

  it('joins the words after -Command into one script, as PowerShell does', () => {
    expect(powershellCommands(['-command', 'Get-Process', '|', 'Select-Object'])).toEqual([
      'Get-Process',
      'Select-Object',
    ]);
  });

  it('reads no script that PowerShell takes from anywhere but -Command', () => {
    expect(powershellCommands(['-EncodedCommand', 'RwBlAHQA'])).toBeUndefined();
    expect(powershellCommands(['-File', 'trust.ps1'])).toBeUndefined();
    expect(powershellCommands(['-NoProfile'])).toBeUndefined();
  });

  it.each([
    ['Get-Process\rcmdkey /list', ['Get-Process', 'cmdkey']],
    ['Get-Process -Id 4 \r\n cmdkey /list', ['Get-Process', 'cmdkey']],
    [
      'Get-Process |ForEach-Object -Process { cmdkey }',
      ['Get-Process', 'ForEach-Object', 'cmdkey'],
    ],
    ['ForEach-Object -begin { $x } -END { cmdkey }', ['ForEach-Object', 'cmdkey']],
  ])('reads each command of %j', (script, names) => {
    expect(commandsOf(script)).toEqual(names);
  });

  it.each([
    ['a method by its name', 'Get-Process -Id 4 | ForEach-Object Kill'],
    ['a method after -MemberName', 'Get-Process -Id 4 | foreach-object -MemberName Kill'],
    ['a method in a string', "Get-Process -Id 4 | ForEach-Object 'Kill'"],
    ['a method in a variable', 'Get-Process -Id 4 | ForEach-Object $_'],
    ['a method after a block', 'Get-Process -Id 4 | ForEach-Object { $_ } Kill'],
    ['a property of a block', 'Get-Process -Id 4 | ForEach-Object { $_ }.Kill'],
    [
      'a curly quote that closes a double-quoted string',
      'Get-Process "a\u201D; cmdkey /list; \u201Cb"',
    ],
    ['a low curly quote in a double-quoted string', 'Get-Process "a\u201E; cmdkey /list; \u201Eb"'],
    [
      'a curly quote that closes a single-quoted string',
      "Get-Process 'a\u2019; cmdkey /list; \u2018b'",
    ],
    ['a low curly quote in a single-quoted string', "Get-Process 'a\u201A; cmdkey /list; \u201Ab'"],
    ['a call operator', "& ('cmd' + 'key') /list"],
    ['a type and a static member', "[Environment]::SetEnvironmentVariable('Path', 'x', 'User')"],
    ['an assignment', "$k = 'cmd' + 'key'"],
    ['a method call', '(Get-Process -Id 4).Kill()'],
    ['an escape', 'Get-Process `\n -Id 4'],
    ['an escape in a string', 'Write-Output "a`$b"'],
    ['a comment', 'Get-Process # hidden'],
    ['a redirection', 'Get-Process > out.txt'],
    ['a scoped variable', 'Get-Process -Name $env:NAME'],
    ['a parameter with its value after a colon', 'Get-Process -Name:x'],
    ['a word that runs into a bracket', 'Get-Process x(1)'],
    ['a path as the command', 'C:\\Windows\\cmdkey.exe /list'],
    ['two values with nothing between them', '"a" "b"'],
    ['an unclosed string', 'Write-Output "a'],
    ['an unclosed bracket', 'ForEach-Object { Get-Process'],
    ['a bracket closed by the wrong one', 'ForEach-Object { Get-Process )'],
    ['a closing bracket with no opening one', 'Get-Process }'],
  ])('reads no script with %s', (_, script) => {
    expect(commandsOf(script)).toBeUndefined();
  });
});
