import { beforeAll, beforeEach, describe, expect, it } from 'vite-plus/test';
import { guardHost, hostGuarded, HostRefused, refuseOnHost, standIn } from './host-guard.ts';

/** What the guard told the person who ran it. */
const told: string[] = [];

describe('outside a guarded run', () => {
  it('says the run is not guarded, refuses nothing and has no stand-in', () => {
    expect(hostGuarded()).toBe(false);
    expect(() => refuseOnHost('Trusting a certificate')).not.toThrow();
    expect(standIn('security', ['add-trusted-cert', 'ca.pem'])).toBeUndefined();
  });
});

describe('a guarded run', () => {
  beforeAll(() => {
    guardHost((message) => told.push(message));
  });

  beforeEach(() => {
    told.length = 0;
  });

  it('says the run is guarded', () => {
    expect(hostGuarded()).toBe(true);
  });

  it('refuses an action on the host, and says what it would change', () => {
    expect(() => refuseOnHost('Trusting a certificate')).toThrow(
      new HostRefused('Trusting a certificate would change this host, so this run stops here.'),
    );
  });

  it('has no stand-in for a tool that leaves the host alone', () => {
    expect(standIn('kubectl', ['version'])).toBeUndefined();
  });

  it.each([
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
    'certutil',
    'update-ca-certificates',
    'update-ca-trust',
    'trust',
  ])('refuses %s', (tool) => {
    expect(() => standIn(tool, ['list'])).toThrow(HostRefused);
  });

  it("has no stand-in for the help of Linux's trust store commands", () => {
    expect(standIn('update-ca-certificates', ['--help'])).toBeUndefined();
    expect(() => standIn('update-ca-certificates', ['--fresh', '--help'])).toThrow(HostRefused);
  });

  it.each([
    ['sh', ['-c', 'security list']],
    ['/bin/bash', ['-lc', 'cd /tmp && FOO=bar /usr/bin/security list']],
    ['bash', ['-euo', 'pipefail', '-c', 'true; env security list']],
    ['bash', ['--login', '-c', '--', "'security' list"]],
    ['zsh', ['-c', 'echo =sudo']],
    ['zsh', ['-c', 'true; - security list']],
    ['zsh', ['-c', 'emulate sh -c "security list"']],
    ['bash', ['-c', 'hash -p /usr/bin/security x; x list']],
    ['bash', ['-c', 'compgen -C "security list"']],
    ['bash', ['-c', 'echo a | mapfile -C "security list" -c 1 x']],
    ['bash', ['-c', 'echo a | readarray -C "security list" -c 1 x']],
    ['tcsh', ['-c', 'hup security list']],
    ['tcsh', ['-c', 'nice +5 security list']],
    ['tcsh', ['-c', 'true', '-c', 'security list']],
    ['csh', ['-c', 'true', '-c', 'security list']],
    ['ash', ['-c', 'security list']],
    ['rbash', ['-c', 'security list']],
    ['mksh', ['-c', 'security list']],
    ['zsh', ['-cobeep', 'security list', 'echo x']],
    ['zsh', ['-cO', 'security list', 'echo x']],
    ['mksh', ['-cT', 'x', 'security list']],
    ['bash', ['-cO', 'extglob', 'security list']],
    ['bash', ['-c', '--rcfile', 'x', 'security list']],
    ['zsh', ['-c', '-0', 'security list']],
    ['xargs', ['-I', 'X', 'sh', '-c', 'X']],
    ['xargs', ['-J', 'X', 'sh', '-c', 'X']],
    ['xargs', ['-0iX', 'env', 'bash', '-c', 'X']],
    ['xargs', ['--replace=X', 'cmd', '/c', 'X']],
    ['sh', ['-c', "sh -c 'cmdkey /list'"]],
    ['sh', ['-c', 'eval "security list"']],
    ['sh', ['-c', 'env --unheard-of x']],
    ['sh', ['-c', '$TOOL list']],
    ['sh', ['-c', 'kubectl version > out.txt']],
    ['sh', ['-c']],
    ['sh', ['install.sh']],
    ['bash', ['-s']],
    ['zsh', []],
    ['fish', ['-c', 'true', '-c', 'security list']],
    ['fish', ['-csu', 'true']],
    ['cmd.exe', ['/c', 'certutil -store']],
    ['cmd', ['/d', '/s/c', 'certutil', '-store']],
    ['cmd', ['/ccertutil -store']],
    ['cmd', ['/c', 'echo a&certutil,-store']],
    ['cmd', ['/c', 'certutil/store']],
    ['cmd', ['/c', 'certutil -store', 'Root']],
    ['cmd', ['/c', 'start', '', '/b', 'certutil', '-store']],
    ['cmd', ['/c', 'start "notepad" /d C:\\Temp /wait certutil -store']],
    ['cmd', ['/c', 'start /b "notepad" certutil -store']],
    ['cmd', ['/c', 'start call certutil/store']],
    ['cmd', ['/c', '"start "notepad" certutil -store"']],
    ['xargs', ['-I', 'X', 'X', 'list']],
    ['xargs', ['-0IX', '/usr/bin/X', 'list']],
    ['xargs', ['-I', 'X', 'env', 'A=b', 'X', 'list']],
    ['xargs', ['-J', 'X', 'nice', '-n', 'X', 'ls']],
    ['xargs', ['-i', '{}', 'list']],
    ['xargs', ['--replace', '{}', 'list']],
    ['xargs', ['--replace=X', 'X', 'list']],
    ['xargs', ['env']],
    ['xargs', ['-n1', 'env', 'A=b']],
    ['xargs', ['nice', '-n', '5']],
    ['xargs', ['timeout', '5']],
    ['xargs', ['xargs']],
    ['xargs', ['tcsh', '-c', 'ls']],
    ['xargs', ['pwsh', '-Command', 'Get-Process']],
    ['xargs', ['cmd', '/c', 'echo']],
    ['cmd', ['/c', 'if exist x certutil -store']],
    ['cmd', ['/c', '@certutil -store']],
    ['cmd', ['/c', 'cert^util -store']],
    ['cmd', ['/k', 'cmd /c certutil']],
    ['cmd', []],
    ['env', ['-S', 'security list']],
    ['env', ['-iSsecurity list']],
    ['env', ['--split-string=-i A=b security', 'list']],
    ['env', ['--split-string', 'sh -c', 'security list']],
    ['env', ['-S', '${TOOL} list']],
    ['env', ['-S', 'kubectl; security list']],
  ])('refuses %s %j, which reaches the host or hides what it runs', (shell, args) => {
    expect(() => standIn(shell, args)).toThrow(HostRefused);
  });

  it.each([
    ['sh', ['-c', 'true']],
    ['bash', ['-c', 'command -v security; echo "not a security tool"\n']],
    ['sh', ['-c', 'HOME=/tmp']],
    ['bash', ['--version']],
    ['sh', ['--help']],
    ['sh', ['-c', 'ls', 'sh', '-l']],
    ['bash', ['-cO', 'extglob', 'ls']],
    ['xargs', ['-n', '1', 'sh', '-c', 'ls']],
    ['xargs', ['-I', 'X', 'ls', 'X']],
    ['xargs', ['-i', 'ls', '{}']],
    ['xargs', ['-I', 'X', 'env', 'A=X', 'ls']],
    ['xargs', ['-J', 'X', 'nice', '-n', '5', 'ls', 'X']],
    ['xargs', []],
    ['xargs', ['-0']],
    ['env', ['xargs']],
    ['xargs', ['command', '-v']],
    ['cmd', ['/?']],
    ['cmd', ['/c', 'start notepad security']],
    ['cmd', ['/c', 'start "security" /d certutil notepad']],
    ['cmd', ['/c', 'start']],
    ['cmd', ['/c', 'start', '', 'C:\\Program Files\\Docker\\Docker Desktop.exe']],
    ['cmd', ['/c', 'echo security & ver']],
    ['env', ['-S', 'kubectl get security']],
    ['env', ['-S']],
  ])('has no stand-in for %s %j, whose script leaves the host alone', (shell, args) => {
    expect(standIn(shell, args)).toBeUndefined();
  });

  it("answers Homebrew's version, by its full path too", () => {
    expect(standIn('/opt/homebrew/bin/brew', ['--version'])).toBe('Homebrew (stand-in)');
    expect(() => standIn('brew', ['install', 'colima'])).toThrow(HostRefused);
  });

  it("answers winget's version and refuses its other commands, by any name and in a wrapper", () => {
    const path = 'C:\\Users\\ada\\AppData\\Local\\Microsoft\\WindowsApps\\WinGet.exe';
    for (const winget of ['winget', 'winget.exe', path]) {
      expect(standIn(winget, ['--version'])).toBe('winget (stand-in)');
      expect(() => standIn(winget, ['install', '--id', 'Helm.Helm'])).toThrow(HostRefused);
      expect(() => standIn('env', [winget, 'show', '--id', 'Helm.Helm'])).toThrow(HostRefused);
    }
    expect(standIn('env', ['winget', '--version'])).toBe('winget (stand-in)');
  });

  it('answers trusting or removing a certificate as done, and says so', () => {
    expect(standIn('/usr/bin/security', ['add-trusted-cert', '-r', 'trustRoot', 'ca.pem'])).toBe(
      '',
    );
    expect(standIn('security', ['delete-certificate', '-c', 'Example'])).toBe('');
    expect(told).toEqual([
      "Left this host's trust store alone: security add-trusted-cert -r trustRoot ca.pem",
      "Left this host's trust store alone: security delete-certificate -c Example",
    ]);
  });

  it.each([
    [
      'security',
      ['add-generic-password', '-a', 'x', '-w', 'example'],
      'security add-generic-password',
    ],
    ['env', ['PASSWORD=example', 'sudo', '-S', 'example'], 'sudo -S'],
    ['sudo', ['PASSWORD=example', 'true'], 'sudo PASSWORD'],
    ['env', ['--password=example', 'true'], 'env --password'],
    ['sh', ['-c', 'security unlock-keychain -p example'], 'sh -c'],
    ['cmd', ['/ccmdkey /add:x /pass:example'], 'cmd /ccmdkey'],
    ['powershell', ['cmdkey /add:x /pass:example'], 'powershell cmdkey'],
    ['cmdkey', ['/pass:example', '/add:x'], 'cmdkey /pass'],
    ['security', ['a:b'], 'security a:b'],
    ['zsh', [], 'zsh'],
  ])('names only the command and its first argument when it refuses %s %j', (tool, args, named) => {
    expect(() => standIn(tool, args)).toThrow(
      new HostRefused(`${named} would change this host, so this run stops here.`),
    );
  });

  it('answers keeping a folder out of Time Machine as done, and refuses any other tmutil', () => {
    expect(standIn('tmutil', ['addexclusion', '/var/cache/example'])).toBe('');
    expect(() => standIn('tmutil', ['disable'])).toThrow(HostRefused);
    expect(told).toEqual([
      "Left this host's Time Machine settings alone: tmutil addexclusion /var/cache/example",
    ]);
  });

  it("refuses PowerShell's certificate stores and Credential Manager, by any name", () => {
    const store = ['-Command', 'Import-Certificate -CertStoreLocation Cert:\\CurrentUser\\Root'];
    expect(() => standIn('powershell.exe', store)).toThrow(HostRefused);
    expect(() => standIn('PowerShell.exe', store)).toThrow(HostRefused);
    expect(() =>
      standIn('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\POWERSHELL.EXE', store),
    ).toThrow(HostRefused);
    expect(() => standIn('pwsh', ['-Command', 'cmdkey /list'])).toThrow(HostRefused);
    expect(() => standIn('Pwsh', ['-Command', 'cmdkey /list'])).toThrow(HostRefused);
  });

  it('reads the name of a host-trust command in any case, by its path in either form', () => {
    expect(() => standIn('/usr/bin/Security', ['list'])).toThrow(HostRefused);
    expect(() => standIn('C:\\Windows\\System32\\CertUtil.exe', ['-store'])).toThrow(HostRefused);
    expect(standIn('SECURITY', ['delete-certificate', '-c', 'Example'])).toBe('');
    expect(told).toEqual([
      "Left this host's trust store alone: security delete-certificate -c Example",
    ]);
  });

  it('looks through each wrapper to the command that it runs', () => {
    expect(() => standIn('env', ['security', 'list'])).toThrow(HostRefused);
    expect(() => standIn('/usr/bin/env', ['-i', 'HOME=/tmp', 'sudo', 'true'])).toThrow(HostRefused);
    expect(() => standIn('nohup', ['nice', '-n', '10', 'launchctl', 'list'])).toThrow(HostRefused);
    expect(() => standIn('timeout', ['5', 'pwsh', '-Command', 'cmdkey /list'])).toThrow(
      HostRefused,
    );
    expect(standIn('env', ['brew', '--version'])).toBe('Homebrew (stand-in)');
    expect(standIn('env', ['-S', 'brew --version'])).toBe('Homebrew (stand-in)');
    expect(standIn('env', ['security', 'add-trusted-cert', 'ca.pem'])).toBe('');
    expect(told).toEqual(["Left this host's trust store alone: security add-trusted-cert ca.pem"]);
  });

  it('has no stand-in for a wrapper that runs a command that leaves the host alone', () => {
    expect(standIn('env', ['kubectl', 'version'])).toBeUndefined();
    expect(standIn('env', ['pwsh', '-Command', 'Get-Process'])).toBeUndefined();
  });

  it.each([
    ['env', ['kubectl', 'get', 'security']],
    ['nice', ['cat', '/etc/security']],
    ['env', ['TOOL=/usr/bin/security', 'kubectl', 'version']],
    ['env', ['-u', 'security', '-i', 'kubectl', 'version']],
    ['env', ['--unset=sudo', '--chdir', 'brew', '--null', 'kubectl']],
    ['env', ['-', 'kubectl', 'sudo']],
    ['env', ['HOME=/tmp']],
    ['nice', ['-n10', '-5', 'kubectl', 'security']],
    ['xargs', ['-I', 'security', '-n1', 'kubectl']],
    ['nohup', ['--', 'kubectl', 'security']],
    ['arch', ['-arm64', '-e', 'TOOL=security', 'kubectl', 'security']],
    ['command', ['-v', 'security']],
    ['arch', ['-arch', 'arm64', 'uname', 'security']],
    ['nice', ['+5', 'kubectl', 'security']],
    ['setsid', ['-cw', '--fork', 'kubectl', 'security']],
    ['setsid', ['--version', 'security']],
    ['gtimeout', ['-s', 'KILL', '5', 'kubectl', 'security']],
    ['genv', ['A=b', 'kubectl', 'get', 'security']],
    ['git', ['log', 'security']],
    ['nice', ['--version', 'security']],
  ])('has no stand-in for %s %j, which only names a guarded command', (wrapper, args) => {
    expect(standIn(wrapper, args)).toBeUndefined();
  });

  it.each([
    ['env', ['-iu', 'HOME', 'A=b', 'C=d', 'security', 'list']],
    ['env', ['--', 'A=b', 'security', 'list']],
    ['timeout', ['-k', '5', '--signal=TERM', '--foreground', '10', 'security', 'list']],
    ['xargs', ['-0n', '1', 'security', 'list']],
    ['time', ['-p', '-o', 'out.txt', 'security', 'list']],
    ['exec', ['-a', 'kubectl', 'security', 'list']],
    ['arch', ['-arch', 'arm64', 'security', 'list']],
    ['setsid', ['-f', '--ctty', '--wait', 'security', 'list']],
    ['gtimeout', ['--kill-after', '5', '10', 'security', 'list']],
    ['/opt/homebrew/bin/genv', ['A=b', 'security', 'list']],
    ['gnice', ['-n', '5', 'security', 'list']],
    ['gnohup', ['security', 'list']],
    ['gtime', ['-v', 'security', 'list']],
    ['gstdbuf', ['-oL', 'security', 'list']],
    ['gxargs', ['-0', 'security', 'list']],
  ])("refuses the guarded command after the wrapper's own words in %s %j", (wrapper, args) => {
    expect(() => standIn(wrapper, args)).toThrow(HostRefused);
  });

  it.each([
    ['env', ['--unheard-of', 'x', 'kubectl']],
    ['nice', ['-z', 'x', 'kubectl']],
    ['nohup', ['-', 'kubectl']],
  ])('refuses %s %j, whose options it cannot read', (wrapper, args) => {
    expect(() => standIn(wrapper, args)).toThrow(HostRefused);
  });

  it('refuses a PowerShell script that hides what it runs, or runs anything but the harmless commands', () => {
    const scripts = [
      "& ('cmd' + 'key') /list",
      "$v = 'Windows.Security.' + 'Credentials'",
      'Get-Process | Stop-Process',
    ];
    for (const script of scripts) {
      expect(() => standIn('powershell', ['-NoProfile', '-Command', script])).toThrow(HostRefused);
    }
    expect(() => standIn('pwsh', ['-EncodedCommand', 'RwBlAHQA'])).toThrow(HostRefused);
  });

  it('has no stand-in for a PowerShell script that leaves the host alone', () => {
    const script =
      'Get-NetTCPConnection -LocalPort 443 | Select-Object -First 1 | ForEach-Object { "$((Get-Process -Id $_.OwningProcess).ProcessName)" }';
    expect(standIn('powershell', ['-NoProfile', '-Command', script])).toBeUndefined();
  });
});
