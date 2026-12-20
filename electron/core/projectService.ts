import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import semver from 'semver';
import type { CustomCommands, PortfolioPreview, ProjectKind, ProjectStatus, ProjectView, RepoSummary, RunState, SelfUpdateInfo } from '../../shared/types';
import { detectFormat, detectPortfolioFile, formatJson, mergePortfolio } from './portfolio/portfolio';
import { AppError } from './errors';
import type { GitHubClient } from './github/githubClient';
import { sameRepoUrl, type GitRunner } from './git/gitRunner';
import { isSelfProject, isSelfRepoName } from './selfGuard';
import { loadProjectContext } from './recipes/context';
import { godotVersion } from './recipes/godotRecipe';
import { detectJava } from './tools/projectTools';
import { classifyFiles, classifyMetadata, mergeKinds } from './recipes/kinds';
import type { PackageJson } from './recipes/types';
import { detectedTypeLabel, resolvePlan } from './recipes/registry';
import type { ProjectRequirements } from './tools/toolsService';
import { clonePath, isInside, type LaunchPipeline } from './runner/launchPipeline';
import type { ProcessManager } from './runner/processManager';
import type { UpdateChecker } from './status/updateChecker';
import { mapLimit, newsSince } from './status/updateChecker';
import type { ProjectStore } from './store/projectStore';
import type { SettingsStore } from './store/settingsStore';

export interface Notifier {
  notify(title: string, body: string): void;
}

export interface ProjectServiceDeps {
  github: Pick<GitHubClient, 'listRepos'> & Partial<Pick<GitHubClient, 'listRootNames' | 'getFileText' | 'getLatestReleaseTag'>>;
  /** Version de l'application en cours d'exécution (package.json), pour la vérification de RepoLaunch (US-48). */
  appVersion?: string;
  /** Pousse la liste à l'interface quand elle change en arrière-plan (types détectés, version de RepoLaunch). */
  emitProjects?(list: ProjectView[]): void;
  git: Pick<GitRunner, 'run'>;
  vscode?: { open(dir: string): void };
  projects: ProjectStore;
  settings: SettingsStore;
  pm: ProcessManager;
  pipeline: () => LaunchPipeline;
  checker: UpdateChecker;
  notifier: Notifier;
  emitStatus(projectId: string, status: ProjectStatus): void;
}

const LOCAL_URL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?(\/\S*)?$/i;
const PROCESS_NAME = /^[\p{L}\d][\p{L}\d _.-]{0,29}$/u;

/** Valide et normalise des commandes personnalisées (US-34). */
export function validateCustom(input: unknown): CustomCommands {
  const fail = (msg: string): never => {
    throw new AppError('INVALID_INPUT', msg);
  };
  if (!input || typeof input !== 'object') fail('Commandes invalides.');
  const c = input as Partial<CustomCommands>;
  const prepare = (Array.isArray(c.prepare) ? c.prepare : [])
    .map((s) => (typeof s === 'string' ? s.trim() : ''))
    .filter(Boolean);
  if (prepare.length > 20) fail('20 commandes de préparation au maximum.');
  const run = (Array.isArray(c.run) ? c.run : []).map((p) => ({
    name: typeof p?.name === 'string' ? p.name.trim() : '',
    command: typeof p?.command === 'string' ? p.command.trim() : '',
  }));
  if (run.length === 0) fail('Indique au moins une commande de lancement.');
  if (run.length > 5) fail('5 commandes de lancement au maximum.');
  const names = new Set<string>();
  for (const p of run) {
    if (!PROCESS_NAME.test(p.name)) fail(`Nom de console invalide : « ${p.name} » (lettres, chiffres, espaces, - . _ ; 30 caractères max).`);
    if (p.name === 'préparation') fail('Le nom « préparation » est réservé.');
    if (names.has(p.name)) fail(`Nom de console en double : « ${p.name} ».`);
    if (!p.command) fail(`La commande de « ${p.name} » est vide.`);
    names.add(p.name);
  }
  const openUrl = typeof c.openUrl === 'string' && c.openUrl.trim() ? c.openUrl.trim() : undefined;
  if (openUrl && !LOCAL_URL.test(openUrl)) fail("L'adresse à ouvrir doit être locale (http://localhost:… ou http://127.0.0.1:…).");
  return { prepare, run, ...(openUrl ? { openUrl } : {}) };
}

/**
 * Façade métier utilisée par l'IPC : liste (US-07/08), lancement, statut (US-30/31),
 * notifications (US-32), mise à jour (US-33), commandes personnalisées (US-34).
 */
export class ProjectService {
  private repos: RepoSummary[] = [];
  private readonly statuses = new Map<string, ProjectStatus>();
  private readonly runStates = new Map<string, RunState>();
  private checkAllRun: Promise<void> | null = null;
  private kindsRun: Promise<void> | null = null;
  private selfUpdate: { repoId: string; info: SelfUpdateInfo } | null = null;

  constructor(private readonly d: ProjectServiceDeps) {}

  async refresh(): Promise<ProjectView[]> {
    this.repos = await this.d.github.listRepos();
    void this.detectRemoteKinds();
    return this.list();
  }

  async list(): Promise<ProjectView[]> {
    const states = await this.d.projects.all();
    const settings = await this.d.settings.get();
    const { cloneDir } = settings;
    const portfolioId = this.portfolioRepoId(settings.portfolioRepo);
    return this.repos.map((repo) => {
      const state = states[repo.id] ?? {};
      const localPath = this.localPathOf(repo, state.localPath, cloneDir);
      const workdir = state.workdir ?? '';
      let detectedType: string | null = null;
      let isSelf = isSelfRepoName(repo.name);
      let kinds = mergeKinds(classifyMetadata(repo), state.kinds ?? []);
      if (localPath) {
        try {
          const root = loadProjectContext(localPath, repo.name);
          const run = loadProjectContext(join(localPath, workdir), repo.name);
          isSelf ||= isSelfProject(root);
          detectedType = detectedTypeLabel(run, state.custom);
          kinds = mergeKinds(classifyMetadata(repo), classifyFiles(root), classifyFiles(run));
        } catch {
          detectedType = null;
        }
      }
      return {
        ...repo,
        cloned: !!localPath,
        localPath,
        detectedType,
        runState: this.runStateOf(repo.id),
        status: localPath ? (this.statuses.get(repo.id) ?? null) : null,
        hasCustomCommands: !!state.custom,
        targetPath: localPath ?? safeClonePath(cloneDir, repo, state.localPath),
        workdir,
        isSelf,
        inPortfolio: !!state.inPortfolio && repo.id !== portfolioId,
        isPortfolio: repo.id === portfolioId,
        kinds,
        selfUpdate: this.selfUpdate?.repoId === repo.id ? this.selfUpdate.info : null,
      };
    });
  }

  setRunState(projectId: string, state: RunState): void {
    this.runStates.set(projectId, state);
  }

  async launch(projectId: string): Promise<void> {
    await this.d.pipeline().launch(this.repo(projectId));
  }

  async stop(projectId: string): Promise<void> {
    await this.d.pipeline().stop(projectId);
  }

  /**
   * Vérifie tous les projets clonés ; notifie les nouveautés (une seule notification groupée).
   * Deux demandes simultanées (démarrage + bouton) partagent la même vérification : pas de doublon.
   */
  checkAll(): Promise<void> {
    this.checkAllRun ??= this.doCheckAll().finally(() => {
      this.checkAllRun = null;
    });
    return this.checkAllRun;
  }

  private async doCheckAll(): Promise<void> {
    await this.checkSelf();
    const targets = await this.clonedTargets();
    const results = await this.d.checker.checkAll(targets, (id, r) => {
      this.statuses.set(id, r.status);
      this.d.emitStatus(id, r.status);
    });
    const states = await this.d.projects.all();
    const previous = Object.fromEntries(Object.entries(states).map(([id, s]) => [id, s.lastRemoteSha]));
    const news = newsSince(previous, results);
    for (const [id, r] of Object.entries(results)) {
      if (r.remoteSha && r.remoteSha !== previous[id]) await this.d.projects.patch(id, { lastRemoteSha: r.remoteSha });
    }
    if (news.length > 0 && (await this.d.settings.get()).notifications) {
      const names = news.map((id) => this.repos.find((r) => r.id === id)?.name ?? id);
      this.d.notifier.notify(
        'RepoLaunch : nouveautés sur GitHub',
        names.length === 1 ? `${names[0]} a reçu de nouveaux commits.` : `${names.join(', ')} ont reçu de nouveaux commits.`,
      );
    }
  }

  /**
   * Vérifie si RepoLaunch est à jour (US-48), même s'il n'est pas cloné et ne peut pas être lancé :
   * compare la version installée à celle du package.json de la branche par défaut sur GitHub.
   * Ne lève jamais d'erreur : un échec (hors ligne…) donne l'état « inconnu ».
   */
  async checkSelf(): Promise<void> {
    const installed = this.d.appVersion;
    const repo = this.repos.find((r) => isSelfRepoName(r.name));
    if (!installed || !repo || !this.d.github.getFileText) return;
    const info = await this.compareSelf(repo, installed, this.d.github.getFileText.bind(this.d.github));
    this.selfUpdate = { repoId: repo.id, info };
    this.d.emitProjects?.(await this.list());
  }

  private async compareSelf(
    repo: RepoSummary,
    installed: string,
    getFileText: NonNullable<ProjectServiceDeps['github']['getFileText']>,
  ): Promise<SelfUpdateInfo> {
    const base = { installed, checkedAt: new Date().toISOString() };
    try {
      const text = await getFileText(repo.id, 'package.json', repo.defaultBranch);
      const latest = text ? (JSON.parse(text) as PackageJson & { version?: string }).version : undefined;
      if (!latest || !semver.valid(latest) || !semver.valid(installed)) {
        return { ...base, latest: latest ?? null, state: 'unknown', installable: false, error: 'Version de RepoLaunch introuvable sur GitHub.' };
      }
      // Le bouton télécharge une Release : sans Release plus récente que la version installée, il ne peut rien installer.
      let release: string | null = null;
      try {
        const tag = (await this.d.github.getLatestReleaseTag?.(repo.id)) ?? null;
        release = tag && semver.valid(semver.coerce(tag)) ? semver.coerce(tag)!.version : null;
      } catch {
        release = null;
      }
      const installable = release !== null && semver.gt(release, installed);
      const cmp = semver.compare(latest, installed);
      return { ...base, latest, state: cmp > 0 ? 'behind' : cmp < 0 ? 'ahead' : 'upToDate', installable };
    } catch (err) {
      return { ...base, latest: null, state: 'unknown', installable: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  /**
   * Détecte en arrière-plan le type (web, CLI, action) des dépôts non clonés en lisant leur racine
   * et leur package.json sur GitHub. Le résultat est mémorisé tant que le dépôt n'a pas reçu de push.
   */
  private detectRemoteKinds(): Promise<void> {
    const { listRootNames, getFileText } = this.d.github;
    if (!listRootNames || !getFileText || !this.d.emitProjects) return Promise.resolve();
    this.kindsRun ??= this.doDetectRemoteKinds(listRootNames.bind(this.d.github), getFileText.bind(this.d.github)).finally(() => {
      this.kindsRun = null;
    });
    return this.kindsRun;
  }

  private async doDetectRemoteKinds(
    listRootNames: NonNullable<ProjectServiceDeps['github']['listRootNames']>,
    getFileText: NonNullable<ProjectServiceDeps['github']['getFileText']>,
  ): Promise<void> {
    try {
      const states = await this.d.projects.all();
      const todo = (await this.list()).filter((p) => !p.localPath && states[p.id]?.kindsAt !== (p.pushedAt ?? ''));
      let stop = false;
      let changed = false;
      await mapLimit(todo, 4, async (p) => {
        if (stop) return;
        try {
          const names = await listRootNames(p.id);
          if (names === null) return; // dépôt vide ou inaccessible : on réessaiera
          let pkg: PackageJson | null = null;
          if (names.includes('package.json')) {
            try {
              pkg = JSON.parse((await getFileText(p.id, 'package.json', p.defaultBranch)) ?? 'null') as PackageJson | null;
            } catch {
              pkg = null;
            }
          }
          const kinds = classifyFiles({ pkg, exists: (rel) => names.includes(rel) });
          await this.d.projects.patch(p.id, { kinds, kindsAt: p.pushedAt ?? '' });
          changed = true;
        } catch (err) {
          // Limite d'appels ou session expirée : inutile d'insister, on reprendra à la prochaine actualisation.
          const code = err instanceof AppError ? err.code : '';
          if (code === 'RATE_LIMIT' || code === 'AUTH_REQUIRED' || code === 'NETWORK') stop = true;
        }
      });
      if (changed) this.d.emitProjects?.(await this.list());
    } catch {
      // Détection facultative : la liste reste utilisable avec les sujets (topics) du dépôt.
    }
  }

  async checkOne(projectId: string): Promise<ProjectStatus> {
    const localPath = await this.requireLocalPath(projectId);
    const r = await this.d.checker.check(localPath);
    this.statuses.set(projectId, r.status);
    this.d.emitStatus(projectId, r.status);
    if (r.remoteSha) await this.d.projects.patch(projectId, { lastRemoteSha: r.remoteSha });
    return r.status;
  }

  async pull(projectId: string): Promise<ProjectStatus> {
    const localPath = await this.requireLocalPath(projectId);
    const r = await this.d.checker.pull(localPath);
    this.statuses.set(projectId, r.status);
    this.d.emitStatus(projectId, r.status);
    if (r.remoteSha) await this.d.projects.patch(projectId, { lastRemoteSha: r.remoteSha });
    return r.status;
  }

  async getCustom(projectId: string): Promise<CustomCommands | null> {
    this.repo(projectId);
    return (await this.d.projects.get(projectId)).custom ?? null;
  }

  /** Enregistre les commandes ; le plan devra être reconfirmé (empreinte effacée). */
  async setCustom(projectId: string, input: unknown): Promise<CustomCommands> {
    this.repo(projectId);
    const custom = validateCustom(input);
    await this.d.projects.patch(projectId, { custom, planHash: undefined });
    return custom;
  }

  async clearCustom(projectId: string): Promise<void> {
    this.repo(projectId);
    await this.d.projects.patch(projectId, { custom: undefined, planHash: undefined });
  }

  /**
   * Emplacement du clone (US-41), avant le premier lancement : dossier absent ou vide, ou clone
   * existant de ce même dépôt (réutilisé tel quel). Déplacer un clone existant est hors périmètre.
   */
  async setClonePath(projectId: string, dir: string): Promise<void> {
    const repo = this.repo(projectId);
    if (typeof dir !== 'string' || !isAbsolute(dir)) throw new AppError('INVALID_INPUT', "L'emplacement doit être un chemin absolu.");
    const view = (await this.list()).find((p) => p.id === projectId)!;
    if (view.cloned && resolve(view.localPath!) !== resolve(dir)) {
      throw new AppError('INVALID_INPUT', `Ce projet est déjà cloné dans ${view.localPath}. Déplacer un clone existant n'est pas pris en charge.`);
    }
    if (existsSync(dir)) {
      if (!statSync(dir).isDirectory()) throw new AppError('INVALID_INPUT', "L'emplacement choisi n'est pas un dossier.");
      if (existsSync(join(dir, '.git'))) {
        const remote = (await this.d.git.run(['remote', 'get-url', 'origin'], dir).catch(() => ({ stdout: '' }))).stdout.trim();
        if (!sameRepoUrl(remote, repo.cloneUrl)) {
          throw new AppError('CLONE_CONFLICT', `Ce dossier contient un autre dépôt${remote ? ` (${remote})` : ''}.`);
        }
      } else if (readdirSync(dir).length > 0) {
        throw new AppError('CLONE_CONFLICT', "Ce dossier n'est pas vide. Choisis un dossier vide, inexistant, ou un clone existant de ce dépôt.");
      }
    }
    await this.d.projects.patch(projectId, { localPath: dir, planHash: undefined });
  }

  /** Sous-dossier de lancement (US-42) : doit exister dans le clone ; mémorisé en relatif. */
  async setWorkdir(projectId: string, dir: string): Promise<string> {
    const localPath = await this.requireLocalPath(projectId);
    if (typeof dir !== 'string' || !isAbsolute(dir) || !existsSync(dir) || !statSync(dir).isDirectory()) {
      throw new AppError('INVALID_INPUT', 'Choisis un dossier existant du projet.');
    }
    // Résolution des liens symboliques / jonctions : impossible de sortir du projet.
    const root = realpathSync(localPath);
    const target = realpathSync(dir);
    if (!isInside(root, target)) throw new AppError('INVALID_INPUT', 'Le dossier de lancement doit se trouver dans le projet.');
    const rel = relative(root, target);
    await this.d.projects.patch(projectId, { workdir: rel || undefined, planHash: undefined });
    return rel;
  }

  async resetWorkdir(projectId: string): Promise<void> {
    this.repo(projectId);
    await this.d.projects.patch(projectId, { workdir: undefined, planHash: undefined });
  }

  // --- Portfolio (US-38 à US-40) -------------------------------------------------------------

  async setInPortfolio(projectId: string, value: boolean): Promise<void> {
    this.repo(projectId);
    await this.d.projects.patch(projectId, { inPortfolio: value === true ? true : undefined });
  }

  /** Aperçu de la mise à jour, sans rien écrire. */
  async portfolioPreview(): Promise<PortfolioPreview> {
    return (await this.preparePortfolio()).preview;
  }

  /**
   * Met à jour le Portfolio : se synchronise avec GitHub, réécrit le fichier des projets (écriture
   * atomique, format d'origine conservé) puis commite et pousse sur la branche
   * par défaut (`main`). Seuls ces fichiers sont commités ; le reste du dossier n'est pas touché.
   */
  async portfolioWrite(): Promise<PortfolioPreview> {
    const settings = await this.d.settings.get();
    const portfolioId = this.portfolioRepoId(settings.portfolioRepo);
    const view = portfolioId ? (await this.list()).find((p) => p.id === portfolioId) : undefined;
    if (view?.localPath) await this.syncPortfolioClone(view.localPath, this.repoById(view.id).defaultBranch);

    const { preview, path, content, root } = await this.preparePortfolio();
    const tmp = `${path}.repolaunch.tmp`;
    await writeFile(tmp, content, 'utf8');
    await rename(tmp, path);

    const branch = this.repoById(preview.portfolioRepo).defaultBranch;
    const paths = [preview.file];
    await this.d.git.run(['add', '--', ...paths], root);
    const staged = await this.d.git.run(['diff', '--cached', '--name-only', '--', ...paths], root);
    let pushed = false;
    if (staged.stdout.trim()) {
      const identity = await this.commitIdentity(root);
      await this.d.git.run([...identity, '-c', 'commit.gpgsign=false', 'commit', '-m', 'Met à jour la liste des projets (RepoLaunch)', '--', ...paths], root);
      await this.pushWithFallback(root, branch);
      pushed = true;
    }
    await this.checkOne(preview.portfolioRepo).catch(() => undefined);
    return { ...preview, pushed };
  }

  /**
   * Pousse avec le jeton de RepoLaunch ; s'il est refusé (la GitHub App est en lecture seule), réessaie
   * avec les identifiants Git de l'utilisateur (Git Credential Manager), comme un `git push` à la main.
   */
  private async pushWithFallback(cwd: string, branch: string): Promise<void> {
    const args = ['push', 'origin', `HEAD:${branch}`];
    try {
      await this.d.git.run(args, cwd, { auth: true });
    } catch (err) {
      if (!(err instanceof AppError) || !/\b(403|401)\b|denied|Permission/i.test(err.message)) throw err;
      try {
        await this.d.git.run(args, cwd);
      } catch (second) {
        throw new AppError(
          'GIT',
          "Push refusé. Le jeton de RepoLaunch est en lecture seule et Git n'a pas d'identifiants enregistrés pour GitHub. " +
            "Soit tu donnes à la GitHub App RepoLaunch la permission « Contents : Read and write » (GitHub → Settings → Developer settings → GitHub Apps), " +
            "soit tu fais un `git push` une fois à la main dans le clone du Portfolio pour enregistrer tes identifiants. " +
            `Détail : ${second instanceof Error ? second.message : String(second)}`,
        );
      }
    }
  }

  private repoById(id: string): RepoSummary {
    return this.repos.find((r) => r.id === id)!;
  }

  /** Identité de commit : celle de Git si elle est configurée, sinon une identité par défaut. */
  private async commitIdentity(cwd: string): Promise<string[]> {
    const has = async (key: string): Promise<boolean> => {
      try {
        return (await this.d.git.run(['config', '--get', key], cwd)).stdout.trim().length > 0;
      } catch {
        return false;
      }
    };
    if ((await has('user.name')) && (await has('user.email'))) return [];
    return ['-c', 'user.name=RepoLaunch', '-c', 'user.email=repolaunch@users.noreply.github.com'];
  }

  /** Vérifie que le clone est sur la branche par défaut puis le met à jour (avance rapide uniquement). */
  private async syncPortfolioClone(dir: string, branch: string): Promise<void> {
    const current = (await this.d.git.run(['rev-parse', '--abbrev-ref', 'HEAD'], dir)).stdout.trim();
    if (current !== branch) {
      throw new AppError('INVALID_INPUT', `Le Portfolio est sur la branche « ${current} » : passe sur « ${branch} » avant de publier la mise à jour.`);
    }
    await this.d.git.run(['pull', '--ff-only', '--quiet'], dir, { auth: true });
  }

  private portfolioRepoId(configured: string): string | null {
    if (configured) return this.repos.some((r) => r.id === configured) ? configured : null;
    return this.repos.find((r) => r.name.toLowerCase() === 'portfolio')?.id ?? null;
  }

  private async preparePortfolio(): Promise<{ preview: PortfolioPreview; path: string; content: string; root: string }> {
    const settings = await this.d.settings.get();
    const portfolioId = this.portfolioRepoId(settings.portfolioRepo);
    if (!portfolioId) {
      throw new AppError('NOT_FOUND', 'Dépôt du portfolio introuvable : choisis-le dans les Paramètres (section Portfolio).');
    }
    const view = (await this.list()).find((p) => p.id === portfolioId)!;
    if (!view.localPath) {
      throw new AppError(
        'NOT_FOUND',
        `Le dépôt ${view.name} n'est pas cloné. Lance-le une première fois, ou choisis son emplacement s'il est déjà sur ton PC.`,
      );
    }
    const rel = settings.portfolioFile || detectPortfolioFile(view.localPath);
    if (!rel) {
      throw new AppError('NOT_FOUND', `Fichier des projets introuvable dans ${view.name} : indique-le dans les Paramètres (ex. src/data/projects.json).`);
    }
    const path = resolve(view.localPath, rel);
    if (!isInside(view.localPath, path)) throw new AppError('INVALID_INPUT', 'Le fichier des projets doit se trouver dans le dépôt du portfolio.');
    let text: string;
    try {
      text = await readFile(path, 'utf8');
    } catch {
      throw new AppError('NOT_FOUND', `Le fichier ${rel} est introuvable dans ${view.name}.`);
    }
    let existing: unknown;
    try {
      existing = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch {
      throw new AppError('INVALID_INPUT', `Le fichier ${rel} n'est pas un JSON valide : il n'a pas été modifié.`);
    }
    const states = await this.d.projects.all();
    const selected = this.repos.filter((r) => states[r.id]?.inPortfolio && r.id !== portfolioId);
    const accountRepos = this.repos.filter((r) => r.id !== portfolioId);
    const { entries, preview } = mergePortfolio(existing, selected, accountRepos);
    return {
      preview: { portfolioRepo: portfolioId, file: rel, ...preview },
      path,
      content: formatJson(entries, detectFormat(text)),
      root: view.localPath,
    };
  }

  /** Outils nécessaires à chaque projet cloné, pour le panneau Outils (US-45). */
  async requirements(): Promise<ProjectRequirements[]> {
    const states = await this.d.projects.all();
    const out: ProjectRequirements[] = [];
    for (const p of await this.list()) {
      if (!p.localPath) continue;
      let prerequisites: ProjectRequirements['prerequisites'] = [];
      try {
        prerequisites = resolvePlan(loadProjectContext(join(p.localPath, p.workdir), p.name), states[p.id]?.custom).prerequisites;
      } catch {
        prerequisites = [];
      }
      // Java (JDK) pour les projets Maven/Gradle, Godot pour les jeux Godot : hors des recettes Node, mais utilisés au lancement.
      try {
        const root = join(p.localPath, p.workdir);
        const java = detectJava(p.localPath) ?? detectJava(root);
        if (java && !prerequisites.some((r) => r.id === 'java')) {
          prerequisites = [...prerequisites, { id: 'java', ...(java.range ? { range: java.range } : {}), reason: 'Compiler et lancer le backend Java.' }];
        }
        const ctx = loadProjectContext(root, p.name);
        if (ctx.exists('project.godot')) {
          const wanted = godotVersion(ctx);
          prerequisites = [...prerequisites, { id: 'godot', ...(wanted ? { range: wanted } : {}), reason: 'Lancer le jeu.' }];
        }
      } catch {
        /* détection facultative : le panneau reste utilisable sans ces outils */
      }
      // Git sert à tous les projets clonés (vérification, mise à jour), même non supportés.
      if (!prerequisites.some((r) => r.id === 'git')) prerequisites = [{ id: 'git', reason: 'Vérifier et mettre à jour le projet.' }, ...prerequisites];
      out.push({ id: p.id, name: p.name, running: p.runState === 'running' || p.runState === 'preparing', prerequisites });
    }
    return out;
  }

  /** Ouvre le dossier de lancement du projet dans VS Code (US-44). */
  async openInVsCode(projectId: string): Promise<void> {
    const { runDir } = await this.pathsOf(projectId);
    if (!runDir) throw new AppError('NOT_FOUND', "Ce projet n'est pas encore cloné : lance-le une première fois.");
    if (!this.d.vscode) throw new AppError('NOT_FOUND', 'VS Code est indisponible.');
    this.d.vscode.open(existsSync(runDir) ? runDir : (await this.pathsOf(projectId)).localPath!);
  }

  /** Dossiers proposés par défaut dans les sélecteurs de l'UI. */
  async pathsOf(projectId: string): Promise<{ targetPath: string; localPath: string | null; runDir: string | null }> {
    const view = (await this.list()).find((p) => p.id === projectId);
    if (!view) throw new AppError('NOT_FOUND', 'Projet introuvable : actualise la liste.');
    return { targetPath: view.targetPath, localPath: view.localPath, runDir: view.localPath ? join(view.localPath, view.workdir) : null };
  }

  repo(projectId: string): RepoSummary {
    const repo = this.repos.find((r) => r.id === projectId);
    if (!repo) throw new AppError('NOT_FOUND', 'Projet introuvable : actualise la liste.');
    return repo;
  }

  private runStateOf(id: string): RunState {
    if (this.d.pipeline().isPreparing(id)) return 'preparing';
    if (this.d.pm.hasServices(id)) return 'running';
    const s = this.runStates.get(id);
    return s === 'failed' ? 'failed' : 'stopped';
  }

  private localPathOf(repo: RepoSummary, remembered: string | undefined, cloneDir: string): string | null {
    for (const p of [remembered, join(cloneDir, repo.name)]) {
      if (p && existsSync(join(p, '.git'))) return p;
    }
    return null;
  }

  private async clonedTargets(): Promise<{ id: string; localPath: string }[]> {
    return (await this.list()).filter((p) => p.localPath).map((p) => ({ id: p.id, localPath: p.localPath! }));
  }

  private async requireLocalPath(projectId: string): Promise<string> {
    const view = (await this.list()).find((p) => p.id === projectId);
    if (!view) throw new AppError('NOT_FOUND', 'Projet introuvable : actualise la liste.');
    if (!view.localPath) throw new AppError('NOT_FOUND', "Ce projet n'est pas encore cloné.");
    return view.localPath;
  }
}

/** Chemin de clone prévu ; ne lève pas d'erreur pour l'affichage (nom de dépôt invalide). */
function safeClonePath(cloneDir: string, repo: RepoSummary, remembered?: string): string {
  try {
    return clonePath(cloneDir, repo, remembered);
  } catch {
    return join(cloneDir, repo.name);
  }
}
