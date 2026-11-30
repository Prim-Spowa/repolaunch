import { describe, expect, it } from 'vitest';
import type { CommandExecutor, ExecResult } from '../exec';
import { DockerDaemon } from './docker';
import { PrereqService, mergePath, parseVersion, wingetArgs } from './prereqs';
import { windowsTerminalCommandLine } from '../runner/terminal';
import { encodePowerShell } from '../recipes/powershell';

/** Faux exécuteur : réponses par commande, enregistre les appels. */
function fakeExec(handler: (file: string, args: string[]) => Partial<ExecResult>) {
  const calls: { file: string; args: string[]; env?: NodeJS.ProcessEnv }[] = [];
  const exec: CommandExecutor = {
    async run(file, args, opts) {
      calls.push({ file, args, env: opts?.env });
      return { code: 0, stdout: '', stderr: '', ...handler(file, args) };
    },
  };
  return { exec, calls };
}

describe('parseVersion / mergePath', () => {
  it.each([
    ['git version 2.43.0.windows.1', '2.43.0'],
    ['v22.11.0', '22.11.0'],
    ['Docker version 27.3.1, build ce12230', '27.3.1'],
    ['git version 2.30', '2.30.0'],
    ['rien', null],
  ])('%s → %s', (out, v) => expect(parseVersion(out)).toBe(v));

  it('fusionne sans doublons, insensible à la casse', () => {
    expect(mergePath('C:\\Program Files\\nodejs\\;C:\\A', 'c:\\a;C:\\B')).toBe('C:\\Program Files\\nodejs\\;C:\\A;C:\\B');
  });
});

describe('PrereqService.check', () => {
  it('Node présent et compatible', async () => {
    const { exec } = fakeExec(() => ({ stdout: 'v22.11.0' }));
    const s = await new PrereqService(exec, 'win32').check({ id: 'node', range: '>=20', reason: 'r' });
    expect(s).toMatchObject({ installed: true, ok: true, version: '22.11.0', installCommand: 'winget install --id OpenJS.NodeJS.LTS -e' });
  });

  it('Node trop ancien', async () => {
    const { exec } = fakeExec(() => ({ stdout: 'v18.20.0' }));
    const s = await new PrereqService(exec, 'win32').check({ id: 'node', range: '>=22', reason: 'r' });
    expect(s).toMatchObject({ installed: true, ok: false, requiredRange: '>=22' });
  });

  it('Git absent', async () => {
    const { exec } = fakeExec(() => ({ code: -1 }));
    const s = await new PrereqService(exec, 'win32').check({ id: 'git', reason: 'r' });
    expect(s).toMatchObject({ installed: false, ok: false, version: null });
  });

  it('Git trop ancien pour l’authentification éphémère (< 2.31)', async () => {
    const { exec } = fakeExec(() => ({ stdout: 'git version 2.30.1' }));
    expect((await new PrereqService(exec, 'win32').check({ id: 'git', reason: 'r' })).ok).toBe(false);
  });

  it('Docker est signalé comme installation lourde', async () => {
    const { exec } = fakeExec(() => ({ code: 1 }));
    const s = await new PrereqService(exec, 'win32').check({ id: 'docker', reason: 'r' });
    expect(s.heavy).toMatchObject({ admin: true, reboot: true });
  });
});

describe('PrereqService.install', () => {
  it('installe via winget en mode silencieux puis relit le PATH', async () => {
    const { exec, calls } = fakeExec((file) => (file === 'powershell.exe' ? { stdout: 'C:\\Program Files\\nodejs\\\r\nC:\\Users\\ali\\bin\r\n' } : {}));
    const svc = new PrereqService(exec, 'win32', () => ({ Path: 'C:\\Windows' }));
    await svc.install('node');
    expect(calls.map((c) => c.file)).toEqual(['winget', 'winget', 'powershell.exe']);
    expect(calls[1]!.args).toEqual(wingetArgs('install', 'OpenJS.NodeJS.LTS'));
    expect(calls[1]!.args).toContain('--silent');
    expect(svc.env()['Path']).toBe('C:\\Program Files\\nodejs\\;C:\\Users\\ali\\bin;C:\\Windows');
  });

  it('tente une mise à jour si l’installation échoue (déjà présent)', async () => {
    const { exec, calls } = fakeExec((file, args) => (file === 'winget' && args[0] === 'install' ? { code: 1 } : {}));
    await new PrereqService(exec, 'win32').install('node');
    expect(calls.some((c) => c.args[0] === 'upgrade')).toBe(true);
  });

  it('mise à jour d’un outil installé : upgrade d’abord, install en secours', async () => {
    const { exec, calls } = fakeExec((file, args) => (file === 'winget' && args[0] === 'upgrade' ? { code: 1 } : {}));
    await new PrereqService(exec, 'win32').wingetInstall('Microsoft.VisualStudioCode', 'VS Code', 'https://x', true);
    expect(calls.filter((c) => c.file === 'winget').map((c) => c.args[0])).toEqual(['--version', 'upgrade', 'install']);
  });

  it('explique quoi faire sans winget', async () => {
    const { exec } = fakeExec(() => ({ code: -1 }));
    await expect(new PrereqService(exec, 'win32').install('git')).rejects.toMatchObject({ code: 'PREREQ_FAILED', message: expect.stringContaining('winget') });
  });

  it('refuse l’installation automatique hors Windows', async () => {
    const { exec } = fakeExec(() => ({}));
    await expect(new PrereqService(exec, 'linux').install('git')).rejects.toMatchObject({ code: 'PREREQ_FAILED' });
  });
});

describe('DockerDaemon', () => {
  it('ne fait rien si Docker répond', async () => {
    const { exec } = fakeExec(() => ({ stdout: '27.3.1' }));
    let launched = false;
    await new DockerDaemon(exec, { platform: 'win32', launchDesktop: () => void (launched = true) }).ensureRunning();
    expect(launched).toBe(false);
  });

  it('démarre Docker Desktop et attend qu’il réponde', async () => {
    let n = 0;
    const { exec } = fakeExec(() => (n++ < 2 ? { code: 1 } : { stdout: '27.3.1' }));
    const logs: string[] = [];
    let launched = '';
    await new DockerDaemon(exec, {
      platform: 'win32',
      desktopPath: () => 'C:\\Program Files\\Docker\\Docker\\Docker Desktop.exe',
      launchDesktop: (p) => void (launched = p),
      sleep: async () => undefined,
    }).ensureRunning((m) => logs.push(m));
    expect(launched).toContain('Docker Desktop.exe');
    expect(logs.at(-1)).toBe('Docker est prêt.');
  });

  it('abandonne après le délai avec un message sur le redémarrage', async () => {
    let t = 0;
    const { exec } = fakeExec(() => ({ code: 1 }));
    await expect(
      new DockerDaemon(exec, {
        platform: 'win32',
        desktopPath: () => 'x.exe',
        launchDesktop: () => undefined,
        sleep: async () => void (t += 10_000),
        now: () => t,
      }).ensureRunning(),
    ).rejects.toMatchObject({ code: 'DOCKER_UNAVAILABLE', message: expect.stringContaining('redémarrage') });
  });

  it('signale Docker Desktop introuvable', async () => {
    const { exec } = fakeExec(() => ({ code: 1 }));
    await expect(new DockerDaemon(exec, { platform: 'win32', desktopPath: () => null }).ensureRunning()).rejects.toMatchObject({ code: 'DOCKER_UNAVAILABLE' });
  });
});

describe('terminal Windows', () => {
  it('ouvre PowerShell via start avec un script encodé (aucun caractère interprété par cmd)', () => {
    const script = "Set-Location -LiteralPath 'C:\\A & B'; Write-Host \"x\" | Out-Null";
    const line = windowsTerminalCommandLine(script);
    expect(line).toMatch(/^\/d \/s \/c start "RepoLaunch" powershell\.exe -NoExit .* -EncodedCommand [A-Za-z0-9+/=]+$/);
    expect(line).toContain(encodePowerShell(script));
    expect(line).not.toContain('&');
  });
});
