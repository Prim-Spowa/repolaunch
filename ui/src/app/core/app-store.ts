import { Injectable, computed, inject, signal } from '@angular/core';
import type {
  AuthState,
  CustomCommands,
  LogLine,
  PortfolioPreview,
  ProjectKind,
  ProjectStatus,
  ProjectView,
  PromptRequest,
  RunState,
  SelfUpdateEvent,
  Settings,
  StepView,
  ToolId,
  ToolInfo,
} from '../../../../shared/types';
import { matchesSearch } from '../../../../shared/format';
import { REPOLAUNCH_API, errorCode, errorMessage } from './bridge';

export interface Toast {
  id: number;
  kind: 'error' | 'info';
  text: string;
}

const MAX_LINES_PER_CHANNEL = 5000;

/**
 * État de l'interface (signals) alimenté par l'API du processus principal.
 * Les composants lisent ces signals et appellent les actions ; aucune logique métier ici.
 */
@Injectable({ providedIn: 'root' })
export class AppStore {
  private readonly api = inject(REPOLAUNCH_API);
  private toastSeq = 0;

  readonly auth = signal<AuthState | null>(null);
  readonly settings = signal<Settings | null>(null);
  readonly projects = signal<ProjectView[]>([]);
  readonly loadingProjects = signal(false);
  readonly checking = signal(false);
  readonly selectedId = signal<string | null>(null);
  readonly steps = signal<Record<string, StepView[]>>({});
  readonly logs = signal<Record<string, Record<string, LogLine[]>>>({});
  readonly prompts = signal<PromptRequest[]>([]);
  readonly toasts = signal<Toast[]>([]);
  /** Projet dont le formulaire de commandes personnalisées est ouvert. */
  readonly customFor = signal<{ projectId: string; reason: string | null; value: CustomCommands | null } | null>(null);
  readonly settingsOpen = signal(false);
  readonly portfolioPreview = signal<PortfolioPreview | null>(null);
  readonly portfolioBusy = signal(false);
  readonly toolsOpen = signal(false);
  readonly tools = signal<ToolInfo[]>([]);
  readonly toolsLoading = signal(false);
  readonly toolsUpdating = signal<ToolId | null>(null);

  /** Texte de la barre de recherche (US-09). */
  /** Mise à jour de RepoLaunch en cours (US-51), null au repos. */
  readonly selfUpdate = signal<SelfUpdateEvent | null>(null);
  /** Version que le bouton peut installer : une Release GitHub plus récente existe. */
  readonly selfBehind = computed(() => {
    const u = this.projects().find((p) => p.selfUpdate?.state === 'behind' && p.selfUpdate.installable)?.selfUpdate;
    return u ? (u.latest ?? null) : null;
  });
  readonly selfUpdating = computed(() => {
    const s = this.selfUpdate()?.state;
    return s === 'checking' || s === 'downloading' || s === 'installing';
  });

  readonly search = signal('');
  /** Filtre par type (US-47) : tous, web, CLI ou GitHub Action. */
  readonly kindFilter = signal<'all' | ProjectKind>('all');
  readonly kindCounts = computed(() => {
    const counts: Record<'all' | ProjectKind, number> = { all: 0, web: 0, cli: 0, action: 0 };
    for (const p of this.projects()) {
      counts.all++;
      for (const k of p.kinds) counts[k]++;
    }
    return counts;
  });
  /** Filtre par visibilité (US-50) : tous, publics ou privés. */
  readonly visibilityFilter = signal<'all' | 'public' | 'private'>('all');
  readonly visibilityCounts = computed(() => {
    const all = this.projects().length;
    const priv = this.projects().filter((p) => p.private).length;
    return { all, public: all - priv, private: priv };
  });
  readonly filteredProjects = computed(() => {
    const q = this.search();
    const kind = this.kindFilter();
    const vis = this.visibilityFilter();
    return this.projects().filter(
      (p) =>
        (kind === 'all' || p.kinds.includes(kind)) &&
        (vis === 'all' || (vis === 'private') === p.private) &&
        matchesSearch(p, q),
    );
  });

  readonly selected = computed(() => this.projects().find((p) => p.id === this.selectedId()) ?? null);
  readonly currentPrompt = computed(() => this.prompts()[0] ?? null);

  constructor() {
    this.api.on('auth:changed', (s) => this.auth.set(s));
    this.api.on('auth:error', (e) => this.toast('error', e.message));
    this.api.on('projects:changed', (list) => this.setProjects(list));
    this.api.on('launch:progress', (p) => this.steps.update((s) => ({ ...s, [p.projectId]: p.steps })));
    this.api.on('run:state', ({ projectId, state }) => this.patchProject(projectId, { runState: state }));
    this.api.on('status:update', ({ projectId, status }) => this.patchProject(projectId, { status }));
    this.api.on('prompt:request', (req) => this.prompts.update((q) => [...q, req]));
    this.api.on('log:lines', (lines) => this.appendLogs(lines));
    this.api.on('self:update', (e) => this.selfUpdate.set(e));
  }

  async init(): Promise<void> {
    try {
      const [auth, settings] = await Promise.all([this.api.auth.state(), this.api.settings.get()]);
      this.settings.set(settings);
      this.auth.set(auth);
      if (auth.state === 'signedIn') await this.loadProjects();
    } catch (err) {
      this.toast('error', errorMessage(err));
      this.auth.set({ state: 'signedOut', clientIdConfigured: false });
    }
  }

  // --- Connexion -----------------------------------------------------------------------------

  async signIn(): Promise<void> {
    await this.run(async () => this.auth.set(await this.api.auth.start()));
  }

  async cancelSignIn(): Promise<void> {
    await this.api.auth.cancel();
    this.auth.set({ state: 'signedOut', clientIdConfigured: !!this.settings()?.githubClientId });
  }

  async signOut(): Promise<void> {
    await this.run(async () => {
      this.auth.set(await this.api.auth.logout());
      this.projects.set([]);
      this.settingsOpen.set(false);
    });
  }

  async saveClientId(clientId: string): Promise<boolean> {
    return this.run(async () => {
      this.settings.set(await this.api.settings.setClientId(clientId));
      const auth = this.auth();
      if (auth?.state === 'signedOut') this.auth.set({ ...auth, clientIdConfigured: true });
    });
  }

  // --- Projets -------------------------------------------------------------------------------

  async loadProjects(): Promise<void> {
    this.loadingProjects.set(true);
    try {
      this.setProjects(await this.api.projects.refresh());
    } catch (err) {
      this.handleError(err);
    } finally {
      this.loadingProjects.set(false);
    }
  }

  select(id: string): void {
    this.selectedId.set(id);
    void this.api.projects.logs(id).then((logs) => this.logs.update((all) => ({ ...all, [id]: logs })));
  }

  async launch(id: string): Promise<void> {
    this.select(id);
    this.logs.update((all) => ({ ...all, [id]: {} }));
    try {
      await this.api.projects.launch(id);
    } catch (err) {
      const code = errorCode(err);
      if (code === 'CANCELLED') return;
      if (code === 'UNSUPPORTED') {
        await this.openCustom(id, errorMessage(err));
        return;
      }
      this.handleError(err);
    } finally {
      // Type détecté, état cloné… peuvent avoir changé.
      void this.api.projects.list().then((l) => this.setProjects(l)).catch(() => undefined);
    }
  }

  async stop(id: string): Promise<void> {
    await this.run(() => this.api.projects.stop(id));
  }

  async checkAll(): Promise<void> {
    this.checking.set(true);
    try {
      await this.api.projects.checkAll();
    } catch (err) {
      this.handleError(err);
    } finally {
      this.checking.set(false);
    }
  }

  async check(id: string): Promise<void> {
    await this.run(async () => this.patchProject(id, { status: await this.api.projects.check(id) }));
  }

  async pull(id: string): Promise<void> {
    await this.run(async () => {
      this.patchProject(id, { status: await this.api.projects.pull(id) });
      this.toast('info', 'Projet mis à jour.');
    });
  }

  async clearLogs(id: string, channel: string): Promise<void> {
    await this.api.projects.clearLogs(id, channel);
    this.logs.update((all) => ({ ...all, [id]: { ...all[id], [channel]: [] } }));
  }

  // --- Dossiers par projet (US-41, US-42) ---------------------------------------------------

  async pickClonePath(id: string): Promise<void> {
    await this.run(async () => {
      if (await this.api.projects.pickClonePath(id)) await this.reloadList();
    });
  }

  async pickWorkdir(id: string): Promise<void> {
    await this.run(async () => {
      if (await this.api.projects.pickWorkdir(id)) await this.reloadList();
    });
  }

  async resetWorkdir(id: string): Promise<void> {
    await this.run(async () => {
      await this.api.projects.resetWorkdir(id);
      await this.reloadList();
    });
  }

  private async reloadList(): Promise<void> {
    this.setProjects(await this.api.projects.list());
  }

  async openInVsCode(id: string): Promise<void> {
    await this.run(() => this.api.projects.openInVsCode(id));
  }

  // --- Outils (US-45, US-46) ----------------------------------------------------------------

  async openTools(): Promise<void> {
    this.toolsOpen.set(true);
    await this.loadTools();
  }

  async loadTools(): Promise<void> {
    this.toolsLoading.set(true);
    try {
      this.tools.set(await this.api.tools.list());
    } catch (err) {
      this.handleError(err);
    } finally {
      this.toolsLoading.set(false);
    }
  }

  async updateTool(id: ToolId): Promise<void> {
    this.toolsUpdating.set(id);
    try {
      this.tools.set(await this.api.tools.update(id));
      const t = this.tools().find((x) => x.id === id);
      this.toast('info', t?.installed ? `${t.label} ${t.version} est en place.` : `${t?.label ?? id} : vérifie l'installation.`);
    } catch (err) {
      this.handleError(err);
    } finally {
      this.toolsUpdating.set(null);
    }
  }

  // --- Mise à jour de RepoLaunch (US-51) -----------------------------------------------------

  /** Télécharge et installe la dernière version, puis l'application se relance (projets lancés arrêtés). */
  async updateSelf(): Promise<void> {
    if (this.selfUpdating()) return;
    const running = this.projects().filter((p) => p.runState === 'running' || p.runState === 'preparing');
    if (running.length > 0) {
      const names = running.map((p) => p.name).join(', ');
      if (!confirm(`La mise à jour ferme RepoLaunch et arrête les projets lancés (${names}). Continuer ?`)) return;
    }
    try {
      await this.api.self.update();
    } catch (err) {
      this.handleError(err);
    }
  }

  // --- Portfolio (US-38 à US-40) -------------------------------------------------------------

  async setInPortfolio(id: string, value: boolean): Promise<void> {
    if (await this.run(() => this.api.projects.setInPortfolio(id, value))) this.patchProject(id, { inPortfolio: value });
  }

  async previewPortfolio(): Promise<void> {
    this.portfolioBusy.set(true);
    try {
      this.portfolioPreview.set(await this.api.portfolio.preview());
    } catch (err) {
      this.handleError(err);
    } finally {
      this.portfolioBusy.set(false);
    }
  }

  async writePortfolio(): Promise<void> {
    await this.run(async () => {
      const pv = await this.api.portfolio.write();
      this.portfolioPreview.set(null);
      const name = this.projects().find((p) => p.id === pv.portfolioRepo)?.name ?? pv.portfolioRepo;
      this.toast('info', pv.pushed ? `${name} mis à jour et poussé sur GitHub (${pv.file}).` : `${name} était déjà à jour : rien à pousser.`);
    });
  }

  async savePortfolioSettings(repo: string, file: string): Promise<boolean> {
    return this.run(async () => {
      this.settings.set(await this.api.settings.setPortfolio(repo, file));
      await this.reloadList();
    });
  }

  // --- Commandes personnalisées -------------------------------------------------------------

  async openCustom(projectId: string, reason: string | null = null): Promise<void> {
    const value = await this.api.projects.getCustom(projectId).catch(() => null);
    this.customFor.set({ projectId, reason, value });
  }

  async saveCustom(projectId: string, custom: CustomCommands): Promise<boolean> {
    const ok = await this.run(async () => {
      await this.api.projects.setCustom(projectId, custom);
      this.customFor.set(null);
      this.patchProject(projectId, { hasCustomCommands: true });
    });
    if (ok) this.toast('info', 'Commandes enregistrées. Clique sur Lancer pour les utiliser.');
    return ok;
  }

  async clearCustom(projectId: string): Promise<void> {
    await this.run(async () => {
      await this.api.projects.clearCustom(projectId);
      this.customFor.set(null);
      this.patchProject(projectId, { hasCustomCommands: false });
    });
  }

  // --- Confirmations -------------------------------------------------------------------------

  async answerPrompt(id: string, accepted: boolean): Promise<void> {
    this.prompts.update((q) => q.filter((p) => p.id !== id));
    await this.api.prompt.respond(id, accepted);
  }

  // --- Paramètres ----------------------------------------------------------------------------

  async pickCloneDir(): Promise<void> {
    await this.run(async () => {
      const s = await this.api.settings.pickCloneDir();
      if (s) this.settings.set(s);
    });
  }

  async setNotifications(enabled: boolean): Promise<void> {
    await this.run(async () => this.settings.set(await this.api.settings.setNotifications(enabled)));
  }

  openExternal(url: string): void {
    void this.api.openExternal(url);
  }

  dismissToast(id: number): void {
    this.toasts.update((t) => t.filter((x) => x.id !== id));
  }

  toast(kind: Toast['kind'], text: string): void {
    const id = ++this.toastSeq;
    this.toasts.update((t) => [...t, { id, kind, text }]);
    setTimeout(() => this.dismissToast(id), kind === 'error' ? 10_000 : 4_000);
  }

  // --- Interne -------------------------------------------------------------------------------

  private setProjects(list: ProjectView[]): void {
    this.projects.set(list);
    if (!this.selectedId() && list.length > 0) this.select(list[0]!.id);
  }

  private patchProject(id: string, patch: Partial<ProjectView> & { runState?: RunState; status?: ProjectStatus }): void {
    this.projects.update((list) => list.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  }

  private appendLogs(lines: LogLine[]): void {
    // Regroupe d'abord par projet/console : une seule copie de tableau par lot.
    const grouped = new Map<string, Map<string, LogLine[]>>();
    for (const l of lines) {
      let byChannel = grouped.get(l.projectId);
      if (!byChannel) grouped.set(l.projectId, (byChannel = new Map()));
      const arr = byChannel.get(l.channel);
      if (arr) arr.push(l);
      else byChannel.set(l.channel, [l]);
    }
    this.logs.update((all) => {
      const next = { ...all };
      for (const [projectId, byChannel] of grouped) {
        const channels = { ...(next[projectId] ?? {}) };
        for (const [channel, added] of byChannel) {
          const arr = [...(channels[channel] ?? []), ...added];
          channels[channel] = arr.length > MAX_LINES_PER_CHANNEL ? arr.slice(-MAX_LINES_PER_CHANNEL) : arr;
        }
        next[projectId] = channels;
      }
      return next;
    });
  }

  private handleError(err: unknown): void {
    if (errorCode(err) === 'AUTH_REQUIRED') {
      this.auth.set({ state: 'signedOut', clientIdConfigured: !!this.settings()?.githubClientId });
    }
    this.toast('error', errorMessage(err));
  }

  /** Exécute une action ; affiche l'erreur éventuelle. Renvoie vrai en cas de succès. */
  private async run(fn: () => Promise<unknown>): Promise<boolean> {
    try {
      await fn();
      return true;
    } catch (err) {
      this.handleError(err);
      return false;
    }
  }
}
