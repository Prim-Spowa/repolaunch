import { describe, expect, it, vi } from 'vitest';
import type { PrereqStatus } from '../../../shared/types';
import type { CommandExecutor } from '../exec';
import { ToolsService, compatible, impactedBy, parseWingetList, type ProjectRequirements } from './toolsService';

const EN_WITH_UPDATE = [
  '   - ',
  '   \\ \r   | \r',
  'Name    Id                Version Available Source',
  '--------------------------------------------------',
  'Node.js OpenJS.NodeJS.LTS 24.11.1 24.12.0   winget',
].join('\r\n');

const FR_NO_UPDATE = ['Nom   ID       Version          Source', '----------------------------------------', 'Git   Git.Git  2.51.0           winget'].join('\n');

describe('parseWingetList (US-45)', () => {
  it('lit version et mise à jour disponible (en-tête anglais, animation de progression)', () => {
    expect(parseWingetList(EN_WITH_UPDATE, 'OpenJS.NodeJS.LTS')).toEqual({ version: '24.11.1', available: '24.12.0' });
  });

  it('sans colonne « Disponible » : aucune mise à jour (en-tête français)', () => {
    expect(parseWingetList(FR_NO_UPDATE, 'Git.Git')).toEqual({ version: '2.51.0', available: null });
  });

  it('colonne Disponible vide pour ce paquet', () => {
    const out = ['Name  Id      Version Available Source', '-------------------------------------', 'Git   Git.Git 2.51.0            winget'].join('\n');
    expect(parseWingetList(out, 'git.git')).toEqual({ version: '2.51.0', available: null });
  });

  it('paquet absent ou sortie inattendue', () => {
    expect(parseWingetList('No installed package found matching input criteria.', 'Git.Git')).toBeNull();
    expect(parseWingetList(FR_NO_UPDATE, 'Docker.DockerDesktop')).toBeNull();
  });
});

describe('compatible / impactedBy', () => {
  it('compare la version disponible à la plage du projet', () => {
    expect(compatible('24.12.0', '>=20')).toBe(true);
    expect(compatible('24.12.0', '^22')).toBe(false);
    expect(compatible(null, '>=20')).toBeNull();
    expect(compatible('24.12.0', undefined)).toBeNull();
  });

  it('VS Code n’impacte aucun lancement', () => {
    const p: ProjectRequirements[] = [{ id: 'a', name: 'A', running: false, prerequisites: [{ id: 'git', reason: '' }] }];
    expect(impactedBy('vscode', p)).toEqual([]);
    expect(impactedBy('git', p)).toHaveLength(1);
  });
});

function status(id: PrereqStatus['id'], version: string | null): PrereqStatus {
  return { id, label: id, installed: !!version, version, ok: !!version, requiredRange: null, reason: '', installCommand: '', manualUrl: '', heavy: null };
}

function setup(running = false) {
  const projects: ProjectRequirements[] = [
    { id: 'p/Voxtrait', name: 'Voxtrait', running, prerequisites: [{ id: 'git', reason: '' }, { id: 'node', range: '>=20', reason: '' }, { id: 'docker', reason: '' }] },
    { id: 'p/Vieux', name: 'Vieux', running: false, prerequisites: [{ id: 'git', reason: '' }, { id: 'node', range: '^22', reason: '' }] },
  ];
  const exec: CommandExecutor = {
    async run(file, args) {
      if (file === 'winget' && args.includes('OpenJS.NodeJS.LTS')) return { code: 0, stdout: EN_WITH_UPDATE, stderr: '' };
      if (file === 'winget' && args.includes('Git.Git')) return { code: 0, stdout: FR_NO_UPDATE, stderr: '' };
      if (file === 'winget') return { code: 1, stdout: 'No installed package found', stderr: '' };
      if (file === 'cmd.exe') return { code: 0, stdout: '11.6.2\r\n', stderr: '' };
      return { code: 1, stdout: '', stderr: '' };
    },
  };
  const wingetInstall = vi.fn(async () => undefined);
  const svc = new ToolsService({
    exec,
    prereqs: {
      env: () => ({}),
      check: async (req) => status(req.id, req.id === 'git' ? '2.51.0' : req.id === 'node' ? '24.11.1' : null),
      wingetInstall,
    },
    projects: async () => projects,
    findVsCode: () => null,
    platform: 'win32',
  });
  return { svc, wingetInstall };
}

describe('ToolsService', () => {
  it('liste versions, mises à jour, npm et projets impactés avec compatibilité', async () => {
    const { svc } = setup();
    const tools = await svc.list();
    expect(tools.map((t) => [t.id, t.installed, t.version, t.available])).toEqual([
      ['git', true, '2.51.0', null],
      ['node', true, '24.11.1', '24.12.0'],
      ['java', false, null, null],
      ['docker', false, null, null],
      ['godot', false, null, null],
      ['vscode', false, null, null],
    ]);
    const node = tools[1]!;
    expect(node.details).toBe('npm 11.6.2');
    expect(node.impacted).toEqual([
      { projectId: 'p/Voxtrait', name: 'Voxtrait', range: '>=20', running: false, compatible: true },
      { projectId: 'p/Vieux', name: 'Vieux', range: '^22', running: false, compatible: false },
    ]);
    expect(tools[0]!.impacted.map((p) => p.name)).toEqual(['Voxtrait', 'Vieux']);
    expect(tools[3]!.impacted.map((p) => p.name)).toEqual(['Voxtrait']);
    expect(tools[3]!.installCommand).toBe('winget install --id Docker.DockerDesktop -e');
    expect(node.installCommand).toBe('winget upgrade --id OpenJS.NodeJS.LTS -e');
  });

  it('met à jour via winget (upgrade si installé, install sinon)', async () => {
    const { svc, wingetInstall } = setup();
    await svc.update('node');
    expect(wingetInstall).toHaveBeenLastCalledWith('OpenJS.NodeJS.LTS', 'Node.js', expect.any(String), true);
    await svc.update('vscode');
    expect(wingetInstall).toHaveBeenLastCalledWith('Microsoft.VisualStudioCode', 'VS Code', expect.any(String), false);
  });

  it('refuse la mise à jour si un projet impacté tourne', async () => {
    const { svc, wingetInstall } = setup(true);
    await expect(svc.update('node')).rejects.toMatchObject({ code: 'ALREADY_RUNNING', message: expect.stringContaining('Voxtrait') });
    expect(wingetInstall).not.toHaveBeenCalled();
    await expect(svc.update('vscode')).resolves.toBeDefined(); // VS Code n'impacte aucun lancement
  });

  it('hors Windows : pas de winget, mise à jour inconnue', async () => {
    const svc = new ToolsService({
      exec: { run: async () => ({ code: 0, stdout: '10.0.0', stderr: '' }) },
      prereqs: { env: () => ({}), check: async (r) => status(r.id, '1.0.0'), wingetInstall: vi.fn() },
      projects: async () => [],
      findVsCode: () => null,
      platform: 'linux',
    });
    const tools = await svc.list();
    expect(tools.every((t) => !t.updateKnown)).toBe(true);
  });
});

describe('ToolsService : Java et Godot', () => {
  function build(projects: ProjectRequirements[], godot: string[] = []) {
    const wingetInstall = vi.fn(async () => undefined);
    const svc = new ToolsService({
      exec: { run: async (file, args) => (file === 'winget' ? { code: 0, stdout: '', stderr: '' } : { code: 1, stdout: '', stderr: String(args) }) },
      prereqs: { env: () => ({}), check: async (r) => status(r.id, r.id === 'java' ? '21.0.5' : null), wingetInstall },
      projects: async () => projects,
      findVsCode: () => null,
      godotVersions: async () => godot,
      platform: 'win32',
    });
    return { svc, wingetInstall };
  }
  const feuvert: ProjectRequirements = { id: 'p/FeuVert', name: 'FeuVert', running: false, prerequisites: [{ id: 'java', range: '>=21', reason: '' }] };
  const runic: ProjectRequirements = { id: 'p/Runic', name: 'Runic', running: false, prerequisites: [{ id: 'godot', range: '4.7.2', reason: '' }] };

  it('Java : version installée, projets concernés et mise à jour par winget (Temurin 21)', async () => {
    const { svc, wingetInstall } = build([feuvert]);
    const java = (await svc.list()).find((t) => t.id === 'java')!;
    expect(java).toMatchObject({ installed: true, version: '21.0.5', updatable: true, installCommand: 'winget upgrade --id EclipseAdoptium.Temurin.21.JDK -e' });
    expect(java.impacted).toEqual([{ projectId: 'p/FeuVert', name: 'FeuVert', range: '>=21', running: false, compatible: null }]);
    await svc.update('java');
    expect(wingetInstall).toHaveBeenCalledWith('EclipseAdoptium.Temurin.21.JDK', 'Java (JDK 21)', expect.any(String), true);
  });

  it('Godot : versions téléchargées par RepoLaunch, sans mise à jour winget', async () => {
    const { svc, wingetInstall } = build([runic], ['4.6.1-stable', '4.7.2-stable', '4.7-stable.tmp']);
    const godot = (await svc.list()).find((t) => t.id === 'godot')!;
    expect(godot).toMatchObject({ installed: true, version: '4.7.2', updatable: false, installCommand: '', updateKnown: false });
    expect(godot.details).toBe('Versions téléchargées : 4.7.2, 4.6.1');
    expect(godot.note).toContain('RepoLaunch télécharge');
    expect(godot.impacted.map((p) => [p.name, p.range])).toEqual([['Runic', '4.7.2']]);
    await expect(svc.update('godot')).rejects.toMatchObject({ code: 'UNSUPPORTED' });
    expect(wingetInstall).not.toHaveBeenCalled();
  });

  it('Godot jamais téléchargé : non installé', async () => {
    const { svc } = build([runic]);
    expect((await svc.list()).find((t) => t.id === 'godot')).toMatchObject({ installed: false, version: null });
  });
});
