import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { CustomCommands, ProjectStatus, ProjectView, RepoSummary, RunState } from '../../shared/types';
import { AppError } from './errors';
import type { GitHubClient } from './github/githubClient';
import { loadProjectContext } from './recipes/context';
import { detectedTypeLabel } from './recipes/registry';
import type { LaunchPipeline } from './runner/launchPipeline';
import type { ProcessManager } from './runner/processManager';
import type { UpdateChecker } from './status/updateChecker';
import { newsSince } from './status/updateChecker';
import type { ProjectStore } from './store/projectStore';
import type { SettingsStore } from './store/settingsStore';

export interface Notifier {
  notify(title: string, body: string): void;
}

export interface ProjectServiceDeps {
  github: Pick<GitHubClient, 'listRepos'>;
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

  constructor(private readonly d: ProjectServiceDeps) {}

  async refresh(): Promise<ProjectView[]> {
    this.repos = await this.d.github.listRepos();
    return this.list();
  }

  async list(): Promise<ProjectView[]> {
    const states = await this.d.projects.all();
    const { cloneDir } = await this.d.settings.get();
    return this.repos.map((repo) => {
      const state = states[repo.id] ?? {};
      const localPath = this.localPathOf(repo, state.localPath, cloneDir);
      let detectedType: string | null = null;
      if (localPath) {
        try {
          detectedType = detectedTypeLabel(loadProjectContext(localPath, repo.name), state.custom);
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
