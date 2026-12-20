import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AuthState, ProjectStatus, RepoSummary } from '../../shared/types';
import { createRemoteWithCommit, git, pushCommit, tempDir } from '../../test/helpers';
import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { AuthController } from './auth/authController';
import { AppError } from './errors';
import { TokenService, type SecretStore } from './auth/tokenService';
import { NodeCommandExecutor } from './exec';
import { GitRunner } from './git/gitRunner';
import { ProjectService, validateCustom, type ProjectServiceDeps } from './projectService';
import { ProcessManager } from './runner/processManager';
import { UpdateChecker } from './status/updateChecker';
import { ProjectStore } from './store/projectStore';
import { SettingsStore } from './store/settingsStore';

function repo(name: string, cloneUrl = `https://github.com/Prim-Spowa/${name}.git`): RepoSummary {
  return { id: `Prim-Spowa/${name}`, name, owner: 'Prim-Spowa', description: null, language: 'TypeScript', private: name === 'Portfolio', archived: false, fork: false, defaultBranch: 'main', cloneUrl, htmlUrl: '', pushedAt: null, homepage: null, topics: [] };
}

type ServiceExtra = Partial<Omit<ProjectServiceDeps, 'github'>> & { github?: Partial<ProjectServiceDeps['github']> };

async function service(repos: RepoSummary[], notificationsOn = true, extra: ServiceExtra = {}) {
  const root = await tempDir('rl-svc-');
  const settings = new SettingsStore(join(root, 'settings.json'));
  await settings.setCloneDir(join(root, 'projets'));
  if (!notificationsOn) await settings.setNotifications(false);
  const projects = new ProjectStore(join(root, 'projects.json'));
  const notes: { title: string; body: string }[] = [];
  const statuses: [string, ProjectStatus][] = [];
  const pm = new ProcessManager();
  const svc = new ProjectService({
    ...extra,
    github: { listRepos: async () => repos, ...extra.github },
    git: extra.git ?? new GitRunner(new NodeCommandExecutor(), null),
    projects,
    settings,
    pm,
    pipeline: () => ({ isPreparing: () => false }) as never,
    checker: new UpdateChecker(new GitRunner(new NodeCommandExecutor(), null)),
    notifier: { notify: (title, body) => void notes.push({ title, body }) },
    emitStatus: (id, s) => void statuses.push([id, s]),
  });
  await svc.refresh();
  return { svc, root, projects, notes, statuses, settings };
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


describe('garde-fou RepoLaunch (US-43)', () => {
  it('signale RepoLaunch par son nom de dépôt', async () => {
    const { svc } = await service([repo('RepoLaunch'), repo('FlakeRadar')]);
    expect((await svc.list()).map((p) => [p.name, p.isSelf])).toEqual([
      ['RepoLaunch', true],
      ['FlakeRadar', false],
    ]);
  });

  it('signale un dépôt renommé qui contient RepoLaunch', async () => {
    const { svc, root } = await service([repo('mon-lanceur')]);
    await cloned(root, 'mon-lanceur');
    await writeFile(join(root, 'projets', 'mon-lanceur', 'package.json'), JSON.stringify({ name: 'repolaunch', productName: 'RepoLaunch' }));
    expect((await svc.list())[0]!.isSelf).toBe(true);
  });
});

describe('emplacement du clone (US-41)', () => {
  it('propose le dossier commun puis mémorise un emplacement choisi (dossier inexistant)', async () => {
    const { svc, root, projects } = await service([repo('Voxtrait')]);
    expect((await svc.list())[0]!.targetPath).toBe(join(root, 'projets', 'Voxtrait'));
    const target = join(root, 'D', 'Dev', 'Voxtrait');
    await projects.patch('Prim-Spowa/Voxtrait', { planHash: 'h' });
    await svc.setClonePath('Prim-Spowa/Voxtrait', target);
    const v = (await svc.list())[0]!;
    expect([v.targetPath, v.cloned]).toEqual([target, false]);
    expect((await projects.get('Prim-Spowa/Voxtrait')).planHash).toBeUndefined();
  });

  it('accepte un dossier vide et un clone existant du même dépôt', async () => {
    const r = await createRemoteWithCommit();
    const { svc, root } = await service([repo('A', r.remote)]);
    const empty = join(root, 'vide');
    await mkdir(empty);
    await expect(svc.setClonePath('Prim-Spowa/A', empty)).resolves.toBeUndefined();
    const existing = join(root, 'existant');
    git(root, 'clone', r.remote, existing);
    await svc.setClonePath('Prim-Spowa/A', existing);
    expect((await svc.list())[0]).toMatchObject({ cloned: true, localPath: existing });
  });

  it('refuse un dossier non vide étranger, un autre dépôt, un chemin relatif, un déplacement', async () => {
    const r = await createRemoteWithCommit();
    const other = await createRemoteWithCommit();
    const { svc, root } = await service([repo('A', r.remote)]);
    const full = join(root, 'plein');
    await mkdir(full);
    await writeFile(join(full, 'x.txt'), 'x');
    await expect(svc.setClonePath('Prim-Spowa/A', full)).rejects.toMatchObject({ code: 'CLONE_CONFLICT' });
    const foreign = join(root, 'autre');
    git(root, 'clone', other.remote, foreign);
    await expect(svc.setClonePath('Prim-Spowa/A', foreign)).rejects.toMatchObject({ code: 'CLONE_CONFLICT' });
    await expect(svc.setClonePath('Prim-Spowa/A', 'relatif')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    git(root, 'clone', r.remote, join(root, 'projets', 'A'));
    await expect(svc.setClonePath('Prim-Spowa/A', join(root, 'ailleurs'))).rejects.toMatchObject({ message: expect.stringContaining('déjà cloné') });
  });
});

describe('sous-dossier de lancement (US-42)', () => {
  it('mémorise le sous-dossier en relatif, détecte le type dedans, efface l’empreinte du plan', async () => {
    const { svc, root, projects } = await service([repo('Mono')]);
    await cloned(root, 'Mono');
    const front = join(root, 'projets', 'Mono', 'frontend');
    await mkdir(front);
    await writeFile(join(front, 'package.json'), JSON.stringify({ name: 'front', scripts: { dev: 'vite' }, devDependencies: { vite: '^6' } }));
    await projects.patch('Prim-Spowa/Mono', { planHash: 'h' });
    expect(await svc.setWorkdir('Prim-Spowa/Mono', front)).toBe('frontend');
    const v = (await svc.list())[0]!;
    expect([v.workdir, v.detectedType]).toEqual(['frontend', 'Web Node (Vite)']);
    expect((await projects.get('Prim-Spowa/Mono')).planHash).toBeUndefined();
    await svc.resetWorkdir('Prim-Spowa/Mono');
    expect((await svc.list())[0]!.workdir).toBe('');
  });

  it('refuse un dossier hors du projet, y compris via un lien symbolique', async () => {
    const { svc, root } = await service([repo('Mono')]);
    await cloned(root, 'Mono');
    const outside = join(root, 'dehors');
    await mkdir(outside);
    await expect(svc.setWorkdir('Prim-Spowa/Mono', outside)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    const link = join(root, 'projets', 'Mono', 'lien');
    await symlink(outside, link);
    await expect(svc.setWorkdir('Prim-Spowa/Mono', link)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(svc.setWorkdir('Prim-Spowa/Mono', join(root, 'projets', 'Mono', 'absent'))).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('exige un projet cloné', async () => {
    const { svc, root } = await service([repo('Mono')]);
    await expect(svc.setWorkdir('Prim-Spowa/Mono', root)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('mise à jour du portfolio (US-38, US-39, US-40)', () => {
  const REAL_FILE = '[\r\n\t{\r\n\t\t"id": "exemple-projet",\r\n\t\t"titre": "Exemple de projet",\r\n\t\t"technologies": ["Astro", "TypeScript"],\r\n\t\t"lien": "https://github.com/exemple/exemple-projet",\r\n\t\t"categorie": "OSS"\r\n\t}\r\n]\r\n';

  async function withPortfolio(extra: ServiceExtra = {}) {
    const r = await createRemoteWithCommit();
    const ctx = await service([repo('Portfolio', r.remote), repo('FlakeRadar'), repo('Voxtrait')], true, extra);
    const dir = join(ctx.root, 'projets', 'Portfolio');
    git(ctx.root, 'clone', r.remote, dir);
    await mkdir(join(dir, 'src', 'data'), { recursive: true });
    await writeFile(join(dir, 'src', 'data', 'projects.json'), REAL_FILE);
    git(dir, 'add', '.');
    git(dir, '-c', 'commit.gpgsign=false', 'commit', '-m', 'projets');
    return { ...ctx, dir, remote: r.remote };
  }

  it('identifie le Portfolio et la case à cocher', async () => {
    const { svc } = await withPortfolio();
    await svc.setInPortfolio('Prim-Spowa/FlakeRadar', true);
    await svc.setInPortfolio('Prim-Spowa/Portfolio', true); // ignoré : le portfolio ne se liste pas lui-même
    const list = await svc.list();
    expect(list.map((p) => [p.name, p.isPortfolio, p.inPortfolio])).toEqual([
      ['Portfolio', true, false],
      ['FlakeRadar', false, true],
      ['Voxtrait', false, false],
    ]);
  });

  it('aperçu puis publication : format conservé, commit poussé sur main', async () => {
    const { svc, dir, statuses, remote } = await withPortfolio();
    await svc.setInPortfolio('Prim-Spowa/FlakeRadar', true);
    const preview = await svc.portfolioPreview();
    expect(preview).toEqual({ portfolioRepo: 'Prim-Spowa/Portfolio', file: 'src/data/projects.json', added: ['FlakeRadar'], updated: [], removed: [], kept: ['Exemple de projet'] });
    expect(await readFileUtf8(join(dir, 'src', 'data', 'projects.json'))).toBe(REAL_FILE); // l'aperçu n'écrit rien

    const done = await svc.portfolioWrite();
    expect(done.pushed).toBe(true);
    const text = await readFileUtf8(join(dir, 'src', 'data', 'projects.json'));
    expect(text.startsWith(REAL_FILE.slice(0, -5))).toBe(true); // entrée existante intacte
    expect(text).toContain('\r\n\t\t"id": "flakeradar",\r\n');
    expect(text.endsWith(']\r\n')).toBe(true);
    expect(JSON.parse(text)).toHaveLength(2);
    expect(git(dir, 'log', '--oneline').trim().split('\n')).toHaveLength(3); // init + projets + mise à jour
    expect(git(remote, 'log', '--oneline', 'main').trim().split('\n')).toHaveLength(3); // poussé sur main
    expect(statuses.at(-1)![1].flags).not.toContain('dirty');

    // Deuxième clic : plus rien à changer, rien n'est poussé.
    expect((await svc.portfolioWrite()).pushed).toBe(false);
    expect(git(remote, 'log', '--oneline', 'main').trim().split('\n')).toHaveLength(3);
  });

  it('si le jeton de RepoLaunch est refusé au push (403), réessaie avec les identifiants Git', async () => {
    const real = new GitRunner(new NodeCommandExecutor(), null);
    const calls: { push: boolean; auth: boolean | undefined }[] = [];
    const git403 = {
      run: async (args: string[], cwd?: string, opts: { auth?: boolean } = {}) => {
        if (args[0] === 'push') {
          calls.push({ push: true, auth: opts.auth });
          if (opts.auth) throw new AppError('GIT', "git push a échoué : remote: Permission to X denied. The requested URL returned error: 403");
        }
        return real.run(args, cwd, opts);
      },
    };
    const { svc, remote } = await withPortfolio({ git: git403 as never });
    await svc.setInPortfolio('Prim-Spowa/FlakeRadar', true);
    expect((await svc.portfolioWrite()).pushed).toBe(true);
    expect(calls).toEqual([{ push: true, auth: true }, { push: true, auth: undefined }]);
    expect(git(remote, 'log', '--oneline', 'main').trim().split('\n')).toHaveLength(3);
  });

  it('refuse de publier si le Portfolio n’est pas sur sa branche principale', async () => {
    const { svc, dir } = await withPortfolio();
    await svc.setInPortfolio('Prim-Spowa/FlakeRadar', true);
    git(dir, 'checkout', '-b', 'brouillon');
    await expect(svc.portfolioWrite()).rejects.toMatchObject({ code: 'INVALID_INPUT', message: expect.stringContaining('brouillon') });
    expect(await readFileUtf8(join(dir, 'src', 'data', 'projects.json'))).toBe(REAL_FILE);
  });

  it('erreurs claires : Portfolio non cloné, fichier absent, fichier configuré, JSON invalide', async () => {
    const solo = await service([repo('Portfolio'), repo('A')]);
    await expect(solo.svc.portfolioPreview()).rejects.toMatchObject({ code: 'NOT_FOUND', message: expect.stringContaining("n'est pas cloné") });

    const { svc, dir, settings } = await withPortfolio();
    await settings.setPortfolio('', 'data/autre.json');
    await expect(svc.portfolioPreview()).rejects.toMatchObject({ code: 'NOT_FOUND', message: expect.stringContaining('data/autre.json') });
    await settings.setPortfolio('', '');
    await writeFile(join(dir, 'src', 'data', 'projects.json'), '{oops');
    await expect(svc.portfolioWrite()).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(await readFileUtf8(join(dir, 'src', 'data', 'projects.json'))).toBe('{oops');
  });

  it('dépôt de portfolio configuré introuvable', async () => {
    const { svc, settings } = await withPortfolio();
    await settings.setPortfolio('Prim-Spowa/Autre', '');
    await expect(svc.portfolioPreview()).rejects.toMatchObject({ code: 'NOT_FOUND', message: expect.stringContaining('Paramètres') });
  });

  it('valide les réglages du portfolio', async () => {
    const s = new SettingsStore(join(await tempDir(), 's.json'));
    await expect(s.setPortfolio('pas un dépôt', '')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(s.setPortfolio('', '../dehors.json')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(s.setPortfolio('', 'C:/x.json')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(await s.setPortfolio('Prim-Spowa/Portfolio', 'src\\data\\projects.json')).toMatchObject({ portfolioFile: 'src/data/projects.json' });
  });
});

async function readFileUtf8(p: string): Promise<string> {
  return (await import('node:fs/promises')).readFile(p, 'utf8');
}

describe('ouvrir dans VS Code (US-44)', () => {
  it('ouvre le dossier de lancement, sinon la racine ; refuse un projet non cloné', async () => {
    const { svc, root, projects } = await service([repo('Mono'), repo('B')]);
    const opened: string[] = [];
    (svc as unknown as { d: { vscode: { open(d: string): void } } }).d.vscode = { open: (d) => void opened.push(d) };
    await cloned(root, 'Mono');
    await svc.openInVsCode('Prim-Spowa/Mono');
    await mkdir(join(root, 'projets', 'Mono', 'front'));
    await projects.patch('Prim-Spowa/Mono', { workdir: 'front' });
    await svc.openInVsCode('Prim-Spowa/Mono');
    expect(opened).toEqual([join(root, 'projets', 'Mono'), join(root, 'projets', 'Mono', 'front')]);
    await expect(svc.openInVsCode('Prim-Spowa/B')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('besoins en outils des projets (US-45)', () => {
  it('liste les prérequis de chaque projet cloné, Git inclus', async () => {
    const { svc, root } = await service([repo('FlakeRadar'), repo('Inconnu'), repo('Absent')]);
    await cloned(root, 'FlakeRadar');
    await writeFile(join(root, 'projets', 'FlakeRadar', 'package.json'), JSON.stringify({ name: 'f', bin: { f: 'a.js' }, engines: { node: '>=20' } }));
    await cloned(root, 'Inconnu');
    const req = await svc.requirements();
    expect(req.map((r) => [r.name, r.prerequisites.map((p) => p.id + (p.range ? p.range : ''))])).toEqual([
      ['FlakeRadar', ['git', 'node>=20']],
      ['Inconnu', ['git']],
    ]);
  });
});

describe('filtre par type (US-47)', () => {
  it('cumule web, CLI et action pour un clone, et lit les sujets d’un dépôt non cloné', async () => {
    const withTopics = { ...repo('Site'), topics: ['website'] };
    const { svc, root } = await service([repo('FlakeRadar'), repo('Front'), withTopics, repo('Rien')]);
    await cloned(root, 'FlakeRadar');
    await writeFile(join(root, 'projets', 'FlakeRadar', 'package.json'), JSON.stringify({ name: 'f', bin: { f: 'a.js' }, scripts: { start: 'node a.js' } }));
    await writeFile(join(root, 'projets', 'FlakeRadar', 'action.yml'), 'name: f');
    await cloned(root, 'Front');
    await writeFile(join(root, 'projets', 'Front', 'package.json'), JSON.stringify({ name: 'front', scripts: { dev: 'vite' } }));
    const kinds = Object.fromEntries((await svc.list()).map((p) => [p.name, p.kinds]));
    expect(kinds).toEqual({ FlakeRadar: ['cli', 'action'], Front: ['web'], Site: ['web'], Rien: [] });
  });

  it('détecte à distance les dépôts non clonés, mémorise selon le dernier push, et prévient l’interface', async () => {
    const calls: string[] = [];
    const emitted: string[][][] = [];
    const files: Record<string, { names: string[]; pkg?: object }> = {
      'Prim-Spowa/Action': { names: ['action.yml', 'README.md'] },
      'Prim-Spowa/Cli': { names: ['package.json'], pkg: { bin: { c: 'x.js' } } },
      'Prim-Spowa/Site': { names: ['package.json'], pkg: { dependencies: { astro: '^5' } } },
    };
    const gh: ServiceExtra['github'] = {
      listRootNames: async (id) => {
        calls.push(`root:${id}`);
        return files[id]?.names ?? null;
      },
      getFileText: async (id) => JSON.stringify(files[id]?.pkg ?? {}),
    };
    const repos = ['Action', 'Cli', 'Site', 'Vide'].map((n) => ({ ...repo(n), pushedAt: '2026-11-01T00:00:00Z' }));
    const { svc, projects } = await service(repos, true, {
      github: gh,
      emitProjects: (list) => void emitted.push(list.map((p) => [p.name, ...p.kinds].slice(0) as unknown as string[]).map((a) => a)),
    });
    await svc.refresh();
    await (svc as unknown as { kindsRun: Promise<void> | null }).kindsRun;
    const byName = Object.fromEntries((await svc.list()).map((p) => [p.name, p.kinds]));
    expect(byName).toEqual({ Action: ['action'], Cli: ['cli'], Site: ['web'], Vide: [] });
    expect(emitted.length).toBeGreaterThan(0);
    expect((await projects.get('Prim-Spowa/Cli')).kindsAt).toBe('2026-11-01T00:00:00Z');

    // Aucun push depuis : pas de nouvel appel GitHub (le dépôt vide, lui, est retenté).
    calls.length = 0;
    await svc.refresh();
    await (svc as unknown as { kindsRun: Promise<void> | null }).kindsRun;
    expect(calls).toEqual(['root:Prim-Spowa/Vide']);
  });

  it('s’arrête sur une limite d’appels sans casser la liste', async () => {
    const gh: ServiceExtra['github'] = {
      listRootNames: async () => {
        throw new AppError('RATE_LIMIT', 'limite');
      },
      getFileText: async () => null,
    };
    const { svc } = await service([repo('A'), repo('B')], true, { github: gh, emitProjects: () => undefined });
    await expect(svc.refresh()).resolves.toHaveLength(2);
  });
});

describe('RepoLaunch est-il à jour ? (US-48)', () => {
  const pkg = (version: string) => JSON.stringify({ name: 'repolaunch', version });
  async function self(installed: string, remote: () => Promise<string | null>, release: () => Promise<string | null> = async () => null) {
    const emitted: unknown[] = [];
    const ctx = await service([repo('RepoLaunch'), repo('Autre')], true, {
      appVersion: installed,
      github: { getFileText: async () => remote(), getLatestReleaseTag: async () => release() },
      emitProjects: (l) => void emitted.push(l),
    });
    return { ...ctx, emitted };
  }
  const selfOf = async (svc: ProjectService) => (await svc.list()).find((p) => p.name === 'RepoLaunch')!.selfUpdate;

  it('signale une version plus récente sur GitHub, même sans clone', async () => {
    const { svc, emitted } = await self('0.3.0', async () => pkg('0.4.0'));
    expect(await selfOf(svc)).toBeNull(); // pas encore vérifié
    await svc.checkAll();
    expect(await selfOf(svc)).toMatchObject({ installed: '0.3.0', latest: '0.4.0', state: 'behind' });
    expect((await svc.list()).find((p) => p.name === 'Autre')!.selfUpdate).toBeNull();
    expect(emitted.length).toBeGreaterThan(0);
  });

  it('à jour, ou en avance sur GitHub', async () => {
    const a = await self('0.3.0', async () => pkg('0.3.0'));
    await a.svc.checkAll();
    expect((await selfOf(a.svc))!.state).toBe('upToDate');
    const b = await self('0.5.0', async () => pkg('0.4.0'));
    await b.svc.checkAll();
    expect((await selfOf(b.svc))!.state).toBe('ahead');
  });

  it('état inconnu (sans erreur) si GitHub est injoignable ou le fichier illisible', async () => {
    const a = await self('0.3.0', async () => {
      throw new AppError('NETWORK', 'Impossible de joindre GitHub.');
    });
    await a.svc.checkAll();
    expect(await selfOf(a.svc)).toMatchObject({ state: 'unknown', latest: null, error: 'Impossible de joindre GitHub.' });
    const b = await self('0.3.0', async () => 'pas du json');
    await b.svc.checkAll();
    expect((await selfOf(b.svc))!.state).toBe('unknown');
    const c = await self('0.3.0', async () => null);
    await c.svc.checkAll();
    expect((await selfOf(c.svc))!.state).toBe('unknown');
  });
});

describe('RepoLaunch : version installable (Releases)', () => {
  const pkg = (v: string) => JSON.stringify({ name: 'repolaunch', version: v });
  const selfOf = async (svc: ProjectService) => (await svc.list()).find((p) => p.name === 'RepoLaunch')!.selfUpdate;
  async function run(installed: string, pkgVersion: string, release: () => Promise<string | null>) {
    const ctx = await service([repo('RepoLaunch')], true, {
      appVersion: installed,
      github: { getFileText: async () => pkg(pkgVersion), getLatestReleaseTag: release },
    });
    await ctx.svc.checkAll();
    return selfOf(ctx.svc);
  }

  it('en retard mais sans Release : non installable (le bouton n’apparaît pas)', async () => {
    expect(await run('0.8.2', '0.8.3', async () => null)).toMatchObject({ state: 'behind', installable: false });
    expect(await run('0.8.2', '0.8.3', async () => 'v0.8.2')).toMatchObject({ state: 'behind', installable: false });
    expect(await run('0.8.2', '0.8.3', async () => {
      throw new Error('réseau');
    })).toMatchObject({ state: 'behind', installable: false });
  });

  it('en retard avec une Release plus récente : installable', async () => {
    expect(await run('0.8.2', '0.8.3', async () => 'v0.8.3')).toMatchObject({ state: 'behind', installable: true });
  });

  it('à jour : rien à installer', async () => {
    expect(await run('0.8.3', '0.8.3', async () => 'v0.8.3')).toMatchObject({ state: 'upToDate', installable: false });
  });
});

describe('requirements() : Java et Godot (panneau Outils)', () => {
  it('ajoute Java pour un backend Maven et Godot pour un jeu Godot, en plus de Git', async () => {
    const { svc, root } = await service([repo('Back'), repo('Jeu'), repo('Simple')]);
    await cloned(root, 'Back');
    await mkdir(join(root, 'projets', 'Back', 'backend'), { recursive: true });
    await writeFile(join(root, 'projets', 'Back', 'package.json'), JSON.stringify({ name: 'b', scripts: { start: 'x' } }));
    await writeFile(join(root, 'projets', 'Back', 'backend', 'pom.xml'), '<java.version>21</java.version>');
    await cloned(root, 'Jeu');
    await writeFile(join(root, 'projets', 'Jeu', 'project.godot'), 'config/features=PackedStringArray("4.7", "Forward Plus")');
    await writeFile(join(root, 'projets', 'Jeu', '.godot-version'), '4.7.2');
    await cloned(root, 'Simple');
    await writeFile(join(root, 'projets', 'Simple', 'package.json'), JSON.stringify({ name: 's' }));
    const byName = Object.fromEntries((await svc.requirements()).map((r) => [r.name, r.prerequisites.map((p) => `${p.id}${p.range ? ' ' + p.range : ''}`)]));
    expect(byName['Back']).toContain('java >=21');
    expect(byName['Jeu']).toContain('godot 4.7.2');
    expect(byName['Simple']!.some((p) => p.startsWith('java') || p.startsWith('godot'))).toBe(false);
  });
});
