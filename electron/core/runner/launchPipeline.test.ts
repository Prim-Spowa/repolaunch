import { existsSync } from 'node:fs';
import { mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { LaunchProgress, PrereqStatus, RepoSummary, RunState } from '../../../shared/types';
import { createFixture } from '../../../test/fixtures';
import { git, tempDir } from '../../../test/helpers';
import { NodeCommandExecutor } from '../exec';
import { GitRunner } from '../git/gitRunner';
import { ProjectStore } from '../store/projectStore';
import { SettingsStore } from '../store/settingsStore';
import { LaunchPipeline, clonePath, runDirOf, type LaunchUi } from './launchPipeline';
import { ProcessManager } from './processManager';

const node = JSON.stringify(process.execPath);

/** Publie un dossier fixture dans un dépôt « distant » local et renvoie le RepoSummary. */
async function publishFixture(name: Parameters<typeof createFixture>[0]): Promise<{ repo: RepoSummary; root: string }> {
  const root = await tempDir('rl-pipe-');
  const src = await createFixture(name, join(root, 'src'));
  const remote = join(root, `${name}.git`);
  git(root, 'init', '--bare', '--initial-branch=main', remote);
  git(src, 'init', '--initial-branch=main');
  git(src, 'add', '.');
  git(src, 'commit', '-m', 'init');
  git(src, 'remote', 'add', 'origin', remote);
  git(src, 'push', '-u', 'origin', 'main');
  return {
    root,
    repo: {
      id: `Prim-Spowa/${name}`,
      name,
      owner: 'Prim-Spowa',
      description: null,
      language: null,
      private: false,
      archived: false,
      fork: false,
      defaultBranch: 'main',
      cloneUrl: remote,
      htmlUrl: '',
      pushedAt: null,
      homepage: null,
      topics: [],
    },
  };
}

function okPrereq(id: PrereqStatus['id']): PrereqStatus {
  return { id, label: id, installed: true, version: '99.0.0', ok: true, requiredRange: null, reason: '', installCommand: '', manualUrl: 'https://x', heavy: null };
}

interface Harness {
  pipeline: LaunchPipeline;
  pm: ProcessManager;
  projects: ProjectStore;
  settings: SettingsStore;
  progress: LaunchProgress[];
  states: RunState[];
  opened: string[];
  terminals: { cwd: string; script: string }[];
  planConfirms: number;
  installs: string[];
  commands: string[];
}

async function harness(root: string, opts: { ui?: Partial<LaunchUi>; missing?: string[]; fakeShell?: boolean } = {}): Promise<Harness> {
  const pm = new ProcessManager();
  const projects = new ProjectStore(join(root, 'data', 'projects.json'));
  const settings = new SettingsStore(join(root, 'data', 'settings.json'));
  await settings.setCloneDir(join(root, 'projets'));
  const missing = new Set(opts.missing ?? []);
  const h: Harness = { pipeline: null as never, pm, projects, settings, progress: [], states: [], opened: [], terminals: [], planConfirms: 0, installs: [], commands: [] };
  if (opts.fakeShell) {
    // Pas de vrai npm dans les tests : on enregistre les commandes et on simule un succès.
    pm.runStep = async (_p, _c, command) => {
      h.commands.push(command);
      return 0;
    };
  }
  h.pipeline = new LaunchPipeline({
    git: new GitRunner(new NodeCommandExecutor(), null),
    projects,
    settings,
    pm,
    prereqs: {
      env: () => ({ ...process.env }),
      check: async (req) => (missing.has(req.id) ? { ...okPrereq(req.id), installed: false, ok: false, version: null } : okPrereq(req.id)),
      install: async (id) => {
        h.installs.push(id);
        missing.delete(id);
      },
    },
    docker: { ensureRunning: async () => void h.commands.push('<ensureDocker>') },
    godot: {
      ensure: async (version) => {
        h.commands.push(`<ensureGodot ${version}>`);
        return '/faux/godot';
      },
    },
    terminal: { open: (cwd, script) => void h.terminals.push({ cwd, script }) },
    ui: {
      confirmPlan: async () => {
        h.planConfirms++;
        return true;
      },
      confirmInstall: async () => true,
      ...opts.ui,
    },
    openExternal: (url) => void h.opened.push(url),
    emitProgress: (p) => void h.progress.push(p),
    emitRunState: (_id, s) => void h.states.push(s),
    fixedUrlDelayMs: 50,
  });
  return h;
}

const lastSteps = (h: Harness) => h.progress.at(-1)!.steps.map((s) => `${s.id}:${s.state}`);

describe('clonePath', () => {
  it('reste dans le dossier de clonage', () => {
    const repo = { name: '..' } as RepoSummary;
    expect(() => clonePath('/tmp/projets', repo)).toThrowError();
    expect(clonePath('/tmp/projets', { name: 'x' } as RepoSummary, '/ailleurs/x')).toBe('/ailleurs/x');
  });
});

describe('LaunchPipeline — CLI Node (FlakeRadar)', () => {
  it('clone, confirme le plan, prépare puis ouvre le terminal', async () => {
    const { repo, root } = await publishFixture('FlakeRadar');
    const h = await harness(root, { fakeShell: true });
    await h.pipeline.launch(repo);
    const dir = join(root, 'projets', 'FlakeRadar');
    expect(existsSync(join(dir, 'package.json'))).toBe(true);
    expect(h.commands).toEqual(['npm ci', 'npm run build']);
    expect(h.terminals).toHaveLength(1);
    expect(h.terminals[0]!.script).toContain('function global:flakeradar');
    expect(lastSteps(h)).toEqual([
      'git:done',
      'clone:done',
      'detect:done',
      'prereqs:done',
      'step:install:done',
      'step:script:build:done',
      'launch:done',
    ]);
    expect(h.progress.at(-1)!.steps[2]!.label).toBe('Type détecté : CLI Node');
    expect(h.states).toEqual(['preparing', 'stopped']); // le terminal est indépendant
    expect((await h.projects.get(repo.id)).localPath).toBe(dir);
  });

  it('ne redemande pas la confirmation d’un plan inchangé et ne reclone pas', async () => {
    const { repo, root } = await publishFixture('FlakeRadar');
    const h = await harness(root, { fakeShell: true });
    await h.pipeline.launch(repo);
    await h.pipeline.launch(repo);
    expect(h.planConfirms).toBe(1);
    expect(lastSteps(h)[1]).toBe('clone:skipped');
  });

  it('s’arrête si le plan est refusé', async () => {
    const { repo, root } = await publishFixture('FlakeRadar');
    const h = await harness(root, { fakeShell: true, ui: { confirmPlan: async () => false } });
    await expect(h.pipeline.launch(repo)).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(h.commands).toEqual([]);
    expect((await h.projects.get(repo.id)).planHash).toBeUndefined();
  });
});

describe('LaunchPipeline — prérequis (US-27)', () => {
  it('installe un prérequis manquant après confirmation puis continue', async () => {
    const { repo, root } = await publishFixture('Portfolio');
    const h = await harness(root, { fakeShell: true, missing: ['node'] });
    // Pas de vrai serveur « npm run dev » dans les tests : le démarrage du service est neutralisé.
    h.pm.startService = () => undefined;
    await h.pipeline.launch(repo);
    expect(h.installs).toEqual(['node']);
  });

  it('arrête le lancement si l’installation est refusée', async () => {
    const { repo, root } = await publishFixture('FlakeRadar');
    const h = await harness(root, { fakeShell: true, missing: ['node'], ui: { confirmInstall: async () => false } });
    const err = await h.pipeline.launch(repo).catch((e) => e);
    expect(err.code).toBe('PREREQ_REFUSED');
    expect(err.message).toContain('https://x');
    expect(h.commands).toEqual([]);
    expect(lastSteps(h)).toContain('prereqs:failed');
    expect(h.states.at(-1)).toBe('failed');
  });

  it('vérifie Git avant de cloner', async () => {
    const { repo, root } = await publishFixture('FlakeRadar');
    const h = await harness(root, { fakeShell: true, missing: ['git'], ui: { confirmInstall: async () => false } });
    await expect(h.pipeline.launch(repo)).rejects.toMatchObject({ code: 'PREREQ_REFUSED' });
    expect(existsSync(join(root, 'projets', 'FlakeRadar'))).toBe(false);
  });
});

describe('LaunchPipeline — Web Node + Docker (Voxtrait)', () => {
  it('crée .env, démarre Docker et l’infra, joue le setup une seule fois, lance app + worker', async () => {
    const { repo, root } = await publishFixture('Voxtrait');
    const h = await harness(root, { fakeShell: true });
    const services: string[] = [];
    h.pm.startService = (_p, name, command) => void services.push(`${name}=${command}`);
    await h.pipeline.launch(repo);
    const dir = join(root, 'projets', 'Voxtrait');
    expect(await readFile(join(dir, '.env'), 'utf8')).toContain('DATABASE_URL');
    expect(h.commands).toEqual(['<ensureDocker>', 'docker compose up -d --wait', 'npm ci', 'npm run dev:setup']);
    expect(services).toEqual(['dev=npm run dev', 'worker=npm run worker']);
    expect((await h.projects.get(repo.id)).setupDone).toBe(true);

    h.commands.length = 0;
    await h.pipeline.launch(repo);
    expect(h.commands).toEqual(['<ensureDocker>', 'docker compose up -d --wait', 'npm ci']);
    expect(lastSteps(h)).toContain('step:env:skipped');
    expect(lastSteps(h)).toContain('step:setup:skipped');
  });
});

describe('LaunchPipeline — projet non supporté et commandes personnalisées (US-34)', () => {
  it('signale un projet non supporté', async () => {
    const { repo, root } = await publishFixture('Inconnu');
    const h = await harness(root);
    await expect(h.pipeline.launch(repo)).rejects.toMatchObject({ code: 'UNSUPPORTED' });
    expect(lastSteps(h)).toContain('detect:failed');
  });

  it('exécute les commandes personnalisées : vrai service, URL ouverte, Stop', async () => {
    const { repo, root } = await publishFixture('Inconnu');
    const h = await harness(root);
    await h.projects.patch(repo.id, {
      custom: {
        prepare: [`${node} -e "require('fs').writeFileSync('prepared.txt','ok')"`],
        run: [{ name: 'app', command: `${node} -e "console.log('Local: http://localhost:4321/'); setInterval(()=>{},1000)"` }],
      },
    });
    await h.pipeline.launch(repo);
    const dir = join(root, 'projets', 'Inconnu');
    expect(existsSync(join(dir, 'prepared.txt'))).toBe(true);
    expect(h.states.at(-1)).toBe('running');
    await new Promise((r) => setTimeout(r, 500));
    expect(h.opened).toEqual(['http://localhost:4321/']);
    await expect(h.pipeline.launch(repo)).rejects.toMatchObject({ code: 'ALREADY_RUNNING' });
    await h.pipeline.stop(repo.id);
    expect(h.pm.isRunning(repo.id)).toBe(false);
    expect(h.states.at(-1)).toBe('stopped');
  });

  it('arrête le lancement si une étape échoue et garde le journal', async () => {
    const { repo, root } = await publishFixture('Inconnu');
    const h = await harness(root);
    await h.projects.patch(repo.id, {
      custom: { prepare: [`${node} -e "console.error('erreur de build'); process.exit(2)"`], run: [{ name: 'app', command: 'x' }] },
    });
    const err = await h.pipeline.launch(repo).catch((e) => e);
    expect(err.code).toBe('STEP_FAILED');
    expect(lastSteps(h)).toContain('step:custom-0:failed');
    expect(lastSteps(h)).toContain('launch:pending');
    expect(h.pm.getLogs(repo.id)['préparation']!.some((l) => l.text === 'erreur de build')).toBe(true);
  });

  it('Stop pendant la préparation interrompt sans erreur', async () => {
    const { repo, root } = await publishFixture('Inconnu');
    const h = await harness(root);
    await h.projects.patch(repo.id, {
      custom: { prepare: [`${node} -e "setTimeout(()=>{},60000)"`, `${node} -e "require('fs').writeFileSync('second.txt','x')"`], run: [{ name: 'app', command: 'x' }] },
    });
    const run = h.pipeline.launch(repo);
    await new Promise((r) => setTimeout(r, 800));
    await h.pipeline.stop(repo.id);
    await expect(run).resolves.toBeUndefined();
    expect(existsSync(join(root, 'projets', 'Inconnu', 'second.txt'))).toBe(false);
    expect(h.states.at(-1)).toBe('stopped');
  });

  it('signale un conflit de port sur l’étape de lancement (US-19)', async () => {
    const { repo, root } = await publishFixture('Inconnu');
    const h = await harness(root);
    await h.projects.patch(repo.id, {
      custom: { prepare: [], run: [{ name: 'app', command: `${node} -e "console.error('Error: listen EADDRINUSE: address already in use :::3000'); process.exit(1)"` }] },
    });
    await h.pipeline.launch(repo);
    await new Promise((r) => setTimeout(r, 800));
    const launch = h.progress.at(-1)!.steps.find((s) => s.id === 'launch')!;
    expect(launch.state).toBe('failed');
    expect(launch.error).toContain('3000');
    expect(h.states.at(-1)).toBe('failed');
  });
});


describe('LaunchPipeline — garde-fou RepoLaunch (US-43)', () => {
  it('refuse de lancer un dépôt nommé RepoLaunch, sans le cloner', async () => {
    const { repo, root } = await publishFixture('FlakeRadar');
    const h = await harness(root, { fakeShell: true });
    await expect(h.pipeline.launch({ ...repo, name: 'RepoLaunch', id: 'Prim-Spowa/RepoLaunch' })).rejects.toMatchObject({ code: 'SELF_LAUNCH' });
    expect(existsSync(join(root, 'projets', 'RepoLaunch'))).toBe(false);
  });

  it('refuse un dépôt renommé qui contient RepoLaunch, avant toute commande', async () => {
    const { repo, root } = await publishFixture('FlakeRadar');
    const h = await harness(root, { fakeShell: true });
    const dir = join(root, 'projets', 'FlakeRadar');
    git(root, 'clone', repo.cloneUrl, dir);
    await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'repolaunch', productName: 'RepoLaunch', bin: { x: 'a.js' } }));
    await expect(h.pipeline.launch(repo)).rejects.toMatchObject({ code: 'SELF_LAUNCH' });
    expect(h.commands).toEqual([]);
    expect(lastSteps(h)).toContain('detect:failed');
  });
});

describe('LaunchPipeline — sous-dossier de lancement (US-42)', () => {
  it('détecte, prépare et lance dans le sous-dossier', async () => {
    const { repo, root } = await publishFixture('Inconnu');
    const h = await harness(root, { fakeShell: true });
    const dir = join(root, 'projets', 'Inconnu');
    git(root, 'clone', repo.cloneUrl, dir);
    await mkdir(join(dir, 'outil'));
    await writeFile(join(dir, 'outil', 'package.json'), JSON.stringify({ name: 'outil', bin: { outil: 'cli.js' }, scripts: { build: 'tsc' } }));
    await h.projects.patch(repo.id, { workdir: 'outil' });
    await h.pipeline.launch(repo);
    expect(h.commands).toEqual(['npm install', 'npm run build']);
    expect(h.terminals[0]!.cwd).toBe(join(dir, 'outil'));
    expect(h.progress.at(-1)!.steps[2]!.label).toBe('Type détecté : CLI Node');
  });

  it('signale un sous-dossier disparu', async () => {
    const { repo, root } = await publishFixture('FlakeRadar');
    const h = await harness(root, { fakeShell: true });
    await h.projects.patch(repo.id, { workdir: 'supprime' });
    await expect(h.pipeline.launch(repo)).rejects.toMatchObject({ code: 'NOT_FOUND', message: expect.stringContaining('supprime') });
  });

  it('runDirOf refuse de sortir du projet (.., lien symbolique)', async () => {
    const root = await tempDir();
    const proj = join(root, 'p');
    await mkdir(join(proj, 'a'), { recursive: true });
    await mkdir(join(root, 'dehors'));
    expect(runDirOf(proj, 'a')).toBe(join(proj, 'a'));
    expect(runDirOf(proj, undefined)).toBe(proj);
    expect(() => runDirOf(proj, '../dehors')).toThrowError(expect.objectContaining({ code: 'INVALID_INPUT' }));
    await symlink(join(root, 'dehors'), join(proj, 'lien'));
    expect(() => runDirOf(proj, 'lien')).toThrowError(expect.objectContaining({ code: 'INVALID_INPUT' }));
  });
});
