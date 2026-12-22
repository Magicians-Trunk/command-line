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

  it.each(['security', 'tmutil', 'secret-tool', 'sudo', 'osascript', 'launchctl', 'certutil'])(
    'refuses %s',
    (tool) => {
      expect(() => standIn(tool, ['list'])).toThrow(HostRefused);
    },
  );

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
