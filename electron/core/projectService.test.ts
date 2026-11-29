import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AuthState, ProjectStatus, RepoSummary } from '../../shared/types';
import { createRemoteWithCommit, git, pushCommit, tempDir } from '../../test/helpers';
import { writeFile } from 'node:fs/promises';
import { AuthController } from './auth/authController';
import { AppError } from './errors';
import { TokenService, type SecretStore } from './auth/tokenService';
import { NodeCommandExecutor } from './exec';
import { GitRunner } from './git/gitRunner';
import { ProjectService, validateCustom } from './projectService';
import { ProcessManager } from './runner/processManager';
import { UpdateChecker } from './status/updateChecker';
import { ProjectStore } from './store/projectStore';
import { SettingsStore } from './store/settingsStore';

function repo(name: string, cloneUrl = `https://github.com/Prim-Spowa/${name}.git`): RepoSummary {
  return { id: `Prim-Spowa/${name}`, name, owner: 'Prim-Spowa', description: null, language: 'TypeScript', private: name === 'Portfolio', archived: false, fork: false, defaultBranch: 'main', cloneUrl, htmlUrl: '', pushedAt: null };
}

async function service(repos: RepoSummary[], notificationsOn = true) {
  const root = await tempDir('rl-svc-');
  const settings = new SettingsStore(join(root, 'settings.json'));
  await settings.setCloneDir(join(root, 'projets'));
  if (!notificationsOn) await settings.setNotifications(false);
  const projects = new ProjectStore(join(root, 'projects.json'));
  const notes: { title: string; body: string }[] = [];
  const statuses: [string, ProjectStatus][] = [];
  const pm = new ProcessManager();
  const svc = new ProjectService({
    github: { listRepos: async () => repos },
    projects,
    settings,
    pm,
    pipeline: () => ({ isPreparing: () => false }) as never,
    checker: new UpdateChecker(new GitRunner(new NodeCommandExecutor(), null)),
    notifier: { notify: (title, body) => void notes.push({ title, body }) },
    emitStatus: (id, s) => void statuses.push([id, s]),
  });
  await svc.refresh();
  return { svc, root, projects, notes, statuses };
}

/** Clone un « distant » dans le dossier de clonage, comme l'aurait fait RepoLaunch. */
async function cloned(root: string, name: string) {
  const r = await createRemoteWithCommit();
  git(root, 'clone', r.remote, join(root, 'projets', name));
  return r;
}

describe('ProjectService.list (US-07, US-08)', () => {
  it('fusionne les dépôts GitHub et l’état local', async () => {
    const { svc, root } = await service([repo('FlakeRadar'), repo('Portfolio')]);
    await cloned(root, 'FlakeRadar');
    await writeFile(join(root, 'projets', 'FlakeRadar', 'package.json'), JSON.stringify({ name: 'flakeradar', bin: { flakeradar: 'dist/cli.js' } }));
    const list = await svc.list();
    expect(list.map((p) => [p.name, p.cloned, p.detectedType, p.runState, p.private])).toEqual([
      ['FlakeRadar', true, 'CLI Node', 'stopped', false],
      ['Portfolio', false, null, 'stopped', true],
    ]);
  });

  it('retrouve un projet cloné ailleurs (dossier de clonage changé)', async () => {
    const { svc, root, projects } = await service([repo('X')]);
    const elsewhere = join(root, 'ailleurs', 'X');
    const r = await createRemoteWithCommit();
    git(root, 'clone', r.remote, elsewhere);
    await projects.patch('Prim-Spowa/X', { localPath: elsewhere });
    expect((await svc.list())[0]!.localPath).toBe(elsewhere);
  });

  it('projet inconnu → NOT_FOUND', async () => {
    const { svc } = await service([]);
    expect(() => svc.repo('a/b')).toThrowError(expect.objectContaining({ code: 'NOT_FOUND' }));
  });
});

describe('ProjectService.checkAll (US-31, US-32)', () => {
  it('notifie une seule fois, en groupé, les projets ayant reçu des commits', async () => {
    const { svc, root, notes, statuses } = await service([repo('FlakeRadar'), repo('Voxtrait'), repo('PRAtlas')]);
    const a = await cloned(root, 'FlakeRadar');
    const b = await cloned(root, 'Voxtrait');
    await cloned(root, 'PRAtlas');

    await svc.checkAll(); // première vérification : référence, aucune notification
    expect(notes).toEqual([]);
    expect(statuses.filter(([, s]) => s.flags[0] === 'upToDate')).toHaveLength(3);

    await pushCommit(a.work, 'x.txt', '1');
    await pushCommit(b.work, 'y.txt', '1');
    await svc.checkAll();
    expect(notes).toHaveLength(1);
    expect(notes[0]!.body).toMatch(/FlakeRadar, Voxtrait ont reçu de nouveaux commits|Voxtrait, FlakeRadar ont reçu de nouveaux commits/);
    const flake = (await svc.list()).find((p) => p.name === 'FlakeRadar')!;
    expect(flake.status).toMatchObject({ behind: 1, flags: ['behind'] });

    await svc.checkAll(); // rien de neuf depuis
    expect(notes).toHaveLength(1);
  });

  it('deux vérifications simultanées ne notifient qu’une fois', async () => {
    const { svc, root, notes } = await service([repo('A')]);
    const a = await cloned(root, 'A');
    await svc.checkAll();
    await pushCommit(a.work, 'x.txt', '1');
    await Promise.all([svc.checkAll(), svc.checkAll()]);
    expect(notes).toHaveLength(1);
  });

  it('respecte la désactivation des notifications', async () => {
    const { svc, root, notes } = await service([repo('A')], false);
    const a = await cloned(root, 'A');
    await svc.checkAll();
    await pushCommit(a.work, 'x.txt', '1');
    await svc.checkAll();
    expect(notes).toEqual([]);
  });

  it('met à jour puis vérifie un projet', async () => {
    const { svc, root } = await service([repo('A')]);
    const a = await cloned(root, 'A');
    await pushCommit(a.work, 'x.txt', '1');
    expect((await svc.checkOne('Prim-Spowa/A')).behind).toBe(1);
    expect((await svc.pull('Prim-Spowa/A')).flags).toEqual(['upToDate']);
  });

  it('refuse de vérifier un projet non cloné', async () => {
    const { svc } = await service([repo('A')]);
    await expect(svc.checkOne('Prim-Spowa/A')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('commandes personnalisées (US-34)', () => {
  it('valide et normalise', () => {
    expect(validateCustom({ prepare: [' pip install . ', ''], run: [{ name: 'app', command: ' python main.py ' }], openUrl: 'http://localhost:8000/' })).toEqual({
      prepare: ['pip install .'],
      run: [{ name: 'app', command: 'python main.py' }],
      openUrl: 'http://localhost:8000/',
    });
  });

  it.each([
    [{ prepare: [], run: [] }, 'au moins une'],
    [{ run: [{ name: 'a', command: '' }] }, 'vide'],
    [{ run: [{ name: 'a;b', command: 'x' }] }, 'Nom de console invalide'],
    [{ run: [{ name: 'a', command: 'x' }, { name: 'a', command: 'y' }] }, 'double'],
    [{ run: [{ name: 'préparation', command: 'x' }] }, 'réservé'],
    [{ run: [{ name: 'a', command: 'x' }], openUrl: 'https://exemple.com' }, 'locale'],
    [null, 'invalides'],
  ])('refuse %j', (input, msg) => {
    expect(() => validateCustom(input)).toThrowError(expect.objectContaining({ code: 'INVALID_INPUT', message: expect.stringContaining(msg) }));
  });

  it('enregistre, efface l’empreinte du plan, puis supprime', async () => {
    const { svc, projects } = await service([repo('A')]);
    await projects.patch('Prim-Spowa/A', { planHash: 'h' });
    await svc.setCustom('Prim-Spowa/A', { prepare: [], run: [{ name: 'app', command: 'x' }] });
    expect(await projects.get('Prim-Spowa/A')).toEqual({ custom: { prepare: [], run: [{ name: 'app', command: 'x' }] } });
    expect((await svc.list())[0]!.hasCustomCommands).toBe(true);
    await svc.clearCustom('Prim-Spowa/A');
    expect(await svc.getCustom('Prim-Spowa/A')).toBeNull();
  });
});

describe('AuthController (US-01)', () => {
  function memoryStore(): SecretStore {
    let v: string | null = null;
    return { load: async () => v, save: async (s) => void (v = s), clear: async () => void (v = null) };
  }

  async function controller(responses: unknown[]) {
    const root = await tempDir();
    const settings = new SettingsStore(join(root, 's.json'));
    await settings.setGithubClientId('Iv23liTEST');
    const tokens = new TokenService(memoryStore(), () => null);
    const emitted: AuthState[] = [];
    const errors: { code: string }[] = [];
    const opened: string[] = [];
    const http = async () => new Response(JSON.stringify(responses.shift()), { status: 200 });
    const ctl = new AuthController({
      settings,
      tokens,
      http,
      getUser: async () => ({ login: 'Prim-Spowa', name: 'Ali', avatarUrl: null }),
      openExternal: (u) => void opened.push(u),
      emit: (s) => void emitted.push(s),
      emitError: (e) => void errors.push(e),
      sleep: async () => undefined,
    });
    return { ctl, emitted, errors, opened, tokens };
  }

  const code = { device_code: 'dc', user_code: 'WDJB-MJHT', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5 };

  it('affiche le code, ouvre GitHub, puis passe à connecté', async () => {
    const { ctl, emitted, opened } = await controller([code, { error: 'authorization_pending' }, { access_token: 'ghu_ok' }]);
    expect(await ctl.state()).toEqual({ state: 'signedOut', clientIdConfigured: true });
    const pending = await ctl.start();
    expect(pending).toMatchObject({ state: 'pending', userCode: 'WDJB-MJHT' });
    expect(opened).toEqual(['https://github.com/login/device']);
    await new Promise((r) => setTimeout(r, 20));
    expect(emitted.at(-1)).toEqual({ state: 'signedIn', login: 'Prim-Spowa', name: 'Ali', avatarUrl: null });
    expect(await ctl.state()).toMatchObject({ state: 'signedIn' });
  });

  it('signale un refus et revient à déconnecté', async () => {
    const { ctl, emitted, errors } = await controller([code, { error: 'access_denied' }]);
    await ctl.start();
    await new Promise((r) => setTimeout(r, 20));
    expect(errors[0]).toMatchObject({ code: 'AUTH_DENIED' });
    expect(emitted.at(-1)).toMatchObject({ state: 'signedOut' });
  });

  it('reste connecté hors ligne', async () => {
    const { ctl, tokens } = await controller([]);
    await tokens.setTokens({ accessToken: 'ghu_x' });
    (ctl as unknown as { d: { getUser: () => Promise<never> } }).d.getUser = async () => {
      throw new AppError('NETWORK', 'hors ligne');
    };
    expect(await ctl.state()).toMatchObject({ state: 'signedIn', login: 'hors ligne' });
  });

  it('se déconnecte', async () => {
    const { ctl, tokens } = await controller([]);
    await tokens.setTokens({ accessToken: 'ghu_x' });
    expect((await ctl.logout()).state).toBe('signedOut');
    expect(await tokens.hasSession()).toBe(false);
  });
});

